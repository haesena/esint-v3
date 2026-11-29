/** publishPoems against the emulators. */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishPoems } from '../../functions/src/poems';

const PROJECT = 'demo-esint';
const admin = getApps()[0] ?? initAdmin({ projectId: PROJECT });
const db = getFirestore(admin);
const E = 'groups/gp/events/sint';

beforeAll(async () => {
	await db.doc('groups/gp').set({ name: 'F', accounts: { uAnna: 'anna' }, currentEventId: 'sint' });
	await db.doc(E).set({
		title: 'Sinterklaas',
		status: 'active',
		celebrationAt: Timestamp.fromDate(new Date('2026-12-05T18:00:00Z')),
		poemsShared: false
	});
	const poem = (over: object) => ({
		authorHouseholdId: 'hA',
		recipientHouseholdId: 'hL',
		forWhom: null,
		title: 'T',
		text: 'tekst',
		status: 'ready',
		revealAuthor: false,
		...over
	});
	await db.doc(`${E}/poems/anon`).set(poem({}));
	await db
		.doc(`${E}/gifts/g1`)
		.set({ buyerHouseholdId: 'hA', recipientHouseholdId: 'hL', name: 'Lego' });
	await db
		.doc(`${E}/poems/signed`)
		.set(poem({ revealAuthor: true, forWhom: 'Lucas', giftId: 'g1' }));
	await db.doc(`${E}/poems/draft`).set(poem({ status: 'draft' }));
	await db.doc(`${E}/publishedPoems/old`).set({ title: 'was ready before' });
});

afterAll(() => deleteAdminApp(admin));

describe('publishPoems', () => {
	it('publishes nothing until an admin shares the poems (also after the date)', async () => {
		const r = await publishPoems(db, 'uAnna', { groupId: 'gp' }, new Date('2026-12-06T10:00:00Z'));
		expect(r).toEqual({ open: false, published: 0 });
		// Left-overs from an earlier share are removed.
		expect((await db.collection(`${E}/publishedPoems`).get()).size).toBe(0);
	});

	it('once shared: finished poems, signed Sint unless revealed', async () => {
		await db.doc(E).update({ poemsShared: true });
		const r = await publishPoems(db, 'uAnna', { groupId: 'gp' });
		expect(r).toEqual({ open: true, published: 2 });
		const docs = await db.collection(`${E}/publishedPoems`).get();
		const byId = Object.fromEntries(docs.docs.map((d) => [d.id, d.data()]));
		expect(Object.keys(byId).sort()).toEqual(['anon', 'signed']);
		expect(byId.anon).toMatchObject({ authorHouseholdId: null, recipientHouseholdId: 'hL' });
		expect(byId.signed).toMatchObject({
			authorHouseholdId: 'hA',
			forWhom: 'Lucas',
			giftName: 'Lego'
		});
		expect(byId.anon).toMatchObject({ giftName: null });
	});

	it('also shares secret poems, signed Sint or with the writer’s own name', async () => {
		await db.doc('groups/gp').update({ 'accounts.uMama': 'mama' });
		await db.doc('groups/gp/members/mama').set({ displayName: 'Mama', householdId: 'hM' });
		await db
			.doc(`${E}/secretGifts/sg`)
			.set({ ownerUid: 'uMama', householdId: 'hM', name: 'Horloge' });
		await db.doc(`${E}/secretPoems/x`).set({
			ownerUid: 'uMama',
			authorHouseholdId: 'hM',
			recipientHouseholdId: 'hM',
			giftId: 'sg',
			title: 'Voor Papa',
			text: 'Lieve Papa',
			status: 'ready',
			revealAuthor: true
		});
		await db.doc(E).update({ poemsShared: true });
		await publishPoems(db, 'uAnna', { groupId: 'gp' });
		expect((await db.doc(`${E}/publishedPoems/secret-x`).get()).data()).toMatchObject({
			authorName: 'Mama',
			authorHouseholdId: null,
			giftName: 'Horloge'
		});
	});

	it('sharing turned off again hides them', async () => {
		await db.doc(E).update({ poemsShared: false });
		expect(await publishPoems(db, 'uAnna', { groupId: 'gp' })).toEqual({
			open: false,
			published: 0
		});
		expect((await db.collection(`${E}/publishedPoems`).get()).size).toBe(0);
	});

	it('only for members', async () => {
		await expect(publishPoems(db, 'stranger', { groupId: 'gp' })).rejects.toThrow('not-a-member');
	});
});
