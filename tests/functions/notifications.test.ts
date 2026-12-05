/** Who gets a notification for a new wish (Firestore emulator, fake FCM sender). */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	notifyBuyers,
	notifyGiftsRevealed,
	notifyNewWish,
	type PushMessage
} from '../../functions/src/notifications';

const PROJECT = 'demo-esint';
const admin = getApps()[0] ?? initAdmin({ projectId: PROJECT });
const db = getFirestore(admin);

beforeAll(async () => {
	const set = (path: string, data: object) => db.doc(path).set(data);
	await set('groups/gn', { name: 'F', description: '', accounts: {} });
	// Mama & Papa share list hM; Alex has hA; Tim has no account yet.
	for (const [id, hid, uid] of [
		['mama', 'hM', 'uMama'],
		['papa', 'hM', 'uPapa'],
		['alex', 'hA', 'uAlex'],
		['tim', 'hT', null]
	] as const) {
		await set(`groups/gn/members/${id}`, {
			displayName: id,
			role: 'member',
			householdId: hid,
			uid
		});
	}
	await set('groups/gn/households/hM', {
		name: 'Mama & Papa',
		listName: 'Mama & Papa',
		memberIds: ['mama', 'papa']
	});
	await set('users/uAlex', { displayName: 'Alex', language: 'en' });
	await set('users/uAlex/devices/phone', { token: 'tok-alex-phone' });
	await set('users/uAlex/devices/old', { token: 'tok-alex-dead' });
	await set('users/uPapa', { displayName: 'Papa' });
	await set('users/uPapa/devices/p', { token: 'tok-papa' });
	await set('users/uMama', { displayName: 'Mama' });
});

afterAll(() => deleteAdminApp(admin));

describe('notifyNewWish', () => {
	const now = new Date();
	const path = { gid: 'gn', hid: 'hM', wid: 'w1' };

	it('notifies the other households (not the list owners) and drops dead tokens', async () => {
		const sent: PushMessage[] = [];
		const result = await notifyNewWish(
			db,
			(messages) => {
				sent.push(...messages);
				return Promise.resolve({
					errors: messages.map((m) =>
						m.token === 'tok-alex-dead' ? 'messaging/registration-token-not-registered' : undefined
					)
				});
			},
			path,
			{ name: 'Sjaal', createdAt: Timestamp.fromDate(now) },
			now
		);
		expect(sent.map((m) => m.token).sort()).toEqual(['tok-alex-dead', 'tok-alex-phone']);
		expect(sent[0].data).toMatchObject({
			title: 'New wish on Mama & Papa',
			body: 'Sjaal',
			url: '/groups/gn/households/hM',
			tag: 'wish-gn-hM'
		});
		expect(result).toEqual({ sent: 1, removed: 1 });
		expect((await db.doc('users/uAlex/devices/old').get()).exists).toBe(false);
		expect((await db.doc('users/uAlex/devices/phone').get()).exists).toBe(true);
	});

	it('stays quiet for old wishes (migration, merged lists)', async () => {
		let called = false;
		await notifyNewWish(
			db,
			(m) => {
				called = true;
				return Promise.resolve({ errors: m.map(() => undefined) });
			},
			path,
			{ name: 'Boek', createdAt: Timestamp.fromDate(new Date('2017-11-01')) },
			now
		);
		expect(called).toBe(false);
	});

	it('tells the buying household when a wish they took is changed or deleted', async () => {
		await db.doc('groups/gn/events/sint').set({ title: 'Sinterklaas', status: 'active' });
		await db.doc('groups/gn/events/sint/gifts/w9').set({
			buyerHouseholdId: 'hA',
			recipientHouseholdId: 'hM',
			wishId: 'w9',
			name: 'Fiets'
		});
		const sent: PushMessage[] = [];
		const fake = (m: PushMessage[]) => {
			sent.push(...m);
			return Promise.resolve({ errors: m.map(() => undefined) });
		};
		await notifyBuyers(db, fake, { gid: 'gn', hid: 'hM', wid: 'w9' }, 'deleted', 'Fiets');
		expect(sent.map((m) => m.token)).toEqual(['tok-alex-phone']);
		expect(sent[0].data).toMatchObject({
			title: 'Wish removed from Mama & Papa',
			body: 'Fiets (you’re buying this)',
			url: '/groups/gn/gifts'
		});

		sent.length = 0;
		await notifyBuyers(db, fake, { gid: 'gn', hid: 'hM', wid: 'nobodyTookThis' }, 'changed', 'X');
		expect(sent).toEqual([]);
	});
});

describe('notifyGiftsRevealed', () => {
	it('tells everyone in the group once, when the gifts are revealed', async () => {
		await db
			.doc('groups/gn/events/sint')
			.set({ title: 'S', status: 'active', giftsRevealed: true });
		const sent: PushMessage[] = [];
		const send = (m: PushMessage[]) => {
			sent.push(...m);
			return Promise.resolve({ errors: m.map(() => undefined) });
		};
		const path = { gid: 'gn', eid: 'sint' };
		// Not on other changes, nor when it was already on.
		await notifyGiftsRevealed(db, send, path, { giftsRevealed: false }, { giftsRevealed: false });
		await notifyGiftsRevealed(db, send, path, { giftsRevealed: true }, { giftsRevealed: true });
		expect(sent).toHaveLength(0);

		await notifyGiftsRevealed(db, send, path, { giftsRevealed: false }, { giftsRevealed: true });
		const tokens = sent.map((m) => m.token);
		expect(tokens).toEqual(expect.arrayContaining(['tok-alex-phone', 'tok-papa']));
		const alex = sent.find((m) => m.token === 'tok-alex-phone');
		expect(alex?.data).toMatchObject({ title: 'The gifts of F are revealed', url: '/archive' });
		const papa = sent.find((m) => m.token === 'tok-papa');
		expect(papa?.data.title).toBe('De cadeaus van F zijn bekend');

		// Switched off and on again: no second message.
		const after = (await db.doc('groups/gn/events/sint').get()).data();
		expect(after?.revealNotifiedAt).toBeTruthy();
		const count = sent.length;
		await notifyGiftsRevealed(
			db,
			send,
			path,
			{ giftsRevealed: false },
			{ ...after, giftsRevealed: true }
		);
		expect(sent).toHaveLength(count);
	});
});
