/** Who gets a notification for a new wish (Firestore emulator, fake FCM sender). */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { notifyNewWish, type PushMessage } from '../../functions/src/notifications';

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
});
