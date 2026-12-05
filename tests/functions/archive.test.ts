/** archivePoems and transcribePoem against the emulators (fake model). */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	PHOTOS_PER_DAY,
	archiveEventPoems,
	transcribePoem,
	type Read
} from '../../functions/src/archive';

const PROJECT = 'demo-esint';
const admin = getApps()[0] ?? initAdmin({ projectId: PROJECT });
const db = getFirestore(admin);
const G = 'groups/ga';
const E = `${G}/events/sint`;
const A = `${G}/archivePoems`;

beforeAll(async () => {
	await db.doc(G).set({
		name: 'F',
		accounts: { uAnna: 'anna', uLies: 'lies', uBob: 'bob' },
		currentEventId: 'sint',
		archivists: ['lies']
	});
	await db.doc(`${G}/members/anna`).set({ displayName: 'Anna', role: 'admin', householdId: 'hA' });
	await db.doc(`${G}/members/lies`).set({ displayName: 'Lies', role: 'member', householdId: 'hL' });
	await db.doc(`${G}/members/bob`).set({ displayName: 'Bob', role: 'member', householdId: 'hA' });
	await db.doc(`${G}/households/hA`).set({ name: 'Anna & Bob', memberIds: ['anna', 'bob'] });
	await db.doc(`${G}/households/hL`).set({ name: 'Lies', memberIds: ['lies'] });
	await db.doc(E).set({
		title: 'Sinterklaas',
		status: 'active',
		celebrationAt: Timestamp.fromDate(new Date('2026-12-05T18:00:00Z'))
	});
	const poem = (over: object) => ({
		authorHouseholdId: 'hA',
		recipientHouseholdId: 'hL',
		forWhom: null,
		giftId: null,
		title: 'T',
		text: 'tekst',
		status: 'ready',
		revealAuthor: false,
		...over
	});
	await db.doc(`${E}/gifts/g1`).set({ name: 'Lego', buyerHouseholdId: 'hA' });
	await db.doc(`${E}/poems/anon`).set(poem({ giftId: 'g1' }));
	await db.doc(`${E}/poems/signed`).set(poem({ revealAuthor: true, forWhom: 'Lucas' }));
	// Not written yet: stays out of the archive.
	await db.doc(`${E}/poems/draft`).set(poem({ text: '' }));
	await db
		.doc(`${E}/secretPoems/s1`)
		.set(
			poem({ ownerUid: 'uAnna', recipientHouseholdId: 'hA', forWhom: 'Bob', revealAuthor: true })
		);
	// Typed in by hand earlier: stays when this year's poems are archived or taken out again.
	await db.doc(`${A}/old`).set({ forWhom: 'Oma', from: '', title: '', text: 'x' });
});
afterAll(() => deleteAdminApp(admin));

describe('archivePoems', () => {
	const now = new Date('2026-12-06T10:00:00Z');

	it('copies the finished poems of this year, always with who wrote them', async () => {
		expect(await archiveEventPoems(db, 'uAnna', { groupId: 'ga' }, now)).toEqual({
			archived: 3,
			removed: 0
		});
		const anon = (await db.doc(`${A}/ev-sint-anon`).get()).data();
		expect(anon).toMatchObject({
			forWhom: 'Lies',
			from: 'Anna & Bob',
			giftName: 'Lego',
			text: 'tekst',
			sourceEventId: 'sint'
		});
		expect((await db.doc(`${A}/ev-sint-signed`).get()).data()).toMatchObject({
			forWhom: 'Lucas',
			from: 'Anna & Bob'
		});
		// A secret poem is signed by the one person who wrote it.
		expect((await db.doc(`${A}/ev-sint-secret-s1`).get()).data()).toMatchObject({
			forWhom: 'Bob',
			from: 'Anna'
		});
		expect((await db.doc(`${A}/ev-sint-draft`).get()).exists).toBe(false);
		expect((await db.doc(E).get()).data()?.archivedAt).toBeTruthy();
	});

	it('archiving again updates the copies and drops poems that were emptied', async () => {
		await db.doc(`${E}/poems/anon`).update({ text: 'verbeterd' });
		await db.doc(`${E}/poems/signed`).update({ text: '' });
		expect(await archiveEventPoems(db, 'uAnna', { groupId: 'ga' }, now)).toEqual({
			archived: 2,
			removed: 1
		});
		expect((await db.doc(`${A}/ev-sint-anon`).get()).data()?.text).toBe('verbeterd');
	});

	it('undo takes only this year out again; only admins can do either', async () => {
		await expect(archiveEventPoems(db, 'uLies', { groupId: 'ga' })).rejects.toThrow('admins-only');
		expect(await archiveEventPoems(db, 'uAnna', { groupId: 'ga', undo: true })).toEqual({
			archived: 0,
			removed: 2
		});
		const left = await db.collection(A).get();
		expect(left.docs.map((d) => d.id)).toEqual(['old']);
	});
});

describe('archivePoems with scans', () => {
	it('copies the scan to the archive folder, and removes it again on undo', async () => {
		const G2 = 'groups/gb';
		await db.doc(G2).set({ name: 'B', accounts: { uAnna: 'anna' }, currentEventId: 'sint' });
		await db
			.doc(`${G2}/members/anna`)
			.set({ displayName: 'Anna', role: 'admin', householdId: 'hA' });
		await db.doc(`${G2}/events/sint`).set({ title: 'S', status: 'active' });
		const scan = `${G2}/events/sint/poems/p1/original.pdf`;
		await db.doc(`${G2}/events/sint/poems/p1`).set({
			authorHouseholdId: 'hA',
			recipientHouseholdId: 'hL',
			forWhom: 'Lucas',
			title: '',
			text: 'tekst',
			status: 'ready',
			revealAuthor: false,
			original: { path: scan, contentType: 'application/pdf' }
		});
		await db.doc(`${G2}/events/sint/poems/p2`).set({
			authorHouseholdId: 'hA',
			recipientHouseholdId: 'hL',
			text: 'zonder scan',
			status: 'ready'
		});
		const files = new Set([scan]);
		const bucket = {
			copy: (from: string, to: string) =>
				files.has(from) ? (files.add(to), Promise.resolve()) : Promise.reject(new Error('404')),
			remove: (path: string) => (files.delete(path), Promise.resolve())
		};
		await archiveEventPoems(db, 'uAnna', { groupId: 'gb' }, new Date(), bucket);
		const copy = 'groups/gb/archive/ev-sint-p1/original.pdf';
		expect((await db.doc(`${G2}/archivePoems/ev-sint-p1`).get()).data()?.original).toEqual({
			path: copy,
			contentType: 'application/pdf'
		});
		expect((await db.doc(`${G2}/archivePoems/ev-sint-p2`).get()).data()?.original).toBeNull();
		expect(files.has(copy) && files.has(scan)).toBe(true);
		await archiveEventPoems(db, 'uAnna', { groupId: 'gb', undo: true }, new Date(), bucket);
		expect([...files]).toEqual([scan]);
	});
});

describe('transcribePoem', () => {
	const read: Read = () =>
		Promise.resolve({
			title: ' Voor Oma ',
			text: 'Sint zat te denken\nwat hij Oma zou schenken',
			inputTokens: 1500,
			outputTokens: 60
		});
	const image = 'aGVsbG8=';

	it('reads a photo for group members and counts it', async () => {
		const r = await transcribePoem(db, read, 'uLies', {
			groupId: 'ga',
			image,
			mediaType: 'image/jpeg'
		});
		expect(r).toEqual({ title: 'Voor Oma', text: 'Sint zat te denken\nwat hij Oma zou schenken' });
		expect((await db.doc('aiUsage/uLies').get()).data()).toMatchObject({
			photo: 1,
			inputTokens: 1500
		});
		// Also for writers of this year's poems (not only archivists).
		const bob = await transcribePoem(db, read, 'uBob', {
			groupId: 'ga',
			image,
			mediaType: 'image/jpeg'
		});
		expect(bob.title).toBe('Voor Oma');
		await expect(
			transcribePoem(db, read, 'stranger', { groupId: 'ga', image, mediaType: 'image/jpeg' })
		).rejects.toThrow('not-a-member');
	});

	it('also reads PDFs', async () => {
		const r = await transcribePoem(db, read, 'uLies', {
			groupId: 'ga',
			image,
			mediaType: 'application/pdf'
		});
		expect(r.text).toContain('Sint');
	});

	it('checks the image and the daily limit', async () => {
		const day = new Date('2026-12-07T10:00:00Z');
		await expect(
			transcribePoem(db, read, 'uAnna', { groupId: 'ga', image: 'x y', mediaType: 'image/jpeg' })
		).rejects.toThrow('image');
		await expect(
			transcribePoem(db, read, 'uAnna', { groupId: 'ga', image, mediaType: 'image/gif' })
		).rejects.toThrow('image');
		await db.doc(`${G}/hintUsage/photos-2026-12-07`).set({ count: PHOTOS_PER_DAY });
		await expect(
			transcribePoem(db, read, 'uAnna', { groupId: 'ga', image, mediaType: 'image/png' }, day)
		).rejects.toThrow('photo-limit');
	});
});
