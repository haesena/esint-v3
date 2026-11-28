/** Integration tests: current event + gifts following their wish (emulators). */
import {
	deleteApp as deleteAdminApp,
	getApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PROJECT = 'demo-esint';
const admin = getApps()[0] ?? initAdmin({ projectId: PROJECT });
const db = getFirestore(admin);
let app: FirebaseApp;
let call: (name: string, data: object) => Promise<Record<string, unknown>>;

async function waitFor<T>(read: () => Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
	const end = Date.now() + timeoutMs;
	while (Date.now() < end) {
		const v = await read();
		if (v !== undefined) return v;
		await new Promise((r) => setTimeout(r, 300));
	}
	throw new Error('timed out');
}

beforeAll(async () => {
	await fetch(
		`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
		{ method: 'DELETE' }
	);
	app = initializeApp({ apiKey: 'demo', projectId: PROJECT }, 'gifts');
	const auth = getAuth(app);
	connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
	const functions = getFunctions(app, 'europe-west1');
	connectFunctionsEmulator(functions, '127.0.0.1', 5001);
	const { user } = await createUserWithEmailAndPassword(
		auth,
		`gifts${Date.now()}@example.com`,
		'geheim123'
	);
	call = async (name, data) =>
		(await httpsCallable(functions, name)(data)).data as Record<string, unknown>;
	await db.doc('groups/gg').set({ name: 'F', description: '', accounts: { [user.uid]: 'anna' } });
	await db
		.doc('groups/gg/members/anna')
		.set({ displayName: 'Anna', photoUrl: null, role: 'member', householdId: 'hA', uid: user.uid });
});

afterAll(async () => {
	await deleteApp(app);
	await deleteAdminApp(admin);
});

describe('ensureCurrentEvent', () => {
	it("creates the group's event once and points the group at it", async () => {
		const first = await call('ensureCurrentEvent', { groupId: 'gg' });
		const year =
			new Date().getUTCMonth() === 11 && new Date().getUTCDate() > 6
				? new Date().getUTCFullYear() + 1
				: new Date().getUTCFullYear();
		expect(first).toEqual({ eventId: 'sint', created: true });
		expect((await db.doc('groups/gg').get()).data()?.currentEventId).toBe('sint');
		expect((await db.doc('groups/gg/events/sint').get()).data()).toMatchObject({
			title: `Sinterklaas ${year}`,
			status: 'active'
		});
		expect(await call('ensureCurrentEvent', { groupId: 'gg' })).toEqual({
			eventId: 'sint',
			created: false
		});
	});

	it('keeps using an existing current event, also after pakjesavond', async () => {
		await db.doc('groups/gg/events/sint-2026').set({ title: 'Sinterklaas 2026', status: 'active' });
		await db.doc('groups/gg').update({ currentEventId: 'sint-2026' });
		expect(await call('ensureCurrentEvent', { groupId: 'gg' })).toEqual({
			eventId: 'sint-2026',
			created: false
		});
	});
});

describe('gifts follow their wish', () => {
	const E = 'groups/gg/events/e1';
	beforeAll(async () => {
		await db.doc(E).set({ title: 'Sint', status: 'active' });
		for (const [id, name] of [
			['w1', 'Plant'],
			['w2', 'Boek']
		]) {
			await db
				.doc(`groups/gg/households/hL/wishes/${id}`)
				.set({ name, url: null, urlTitle: null, createdBy: 'lies' });
			await db.doc(`${E}/claims/${id}`).set({ recipientHouseholdId: 'hL', wishId: id });
			await db.doc(`${E}/gifts/${id}`).set({
				buyerHouseholdId: 'hA',
				recipientHouseholdId: 'hL',
				wishId: id,
				name,
				manual: false,
				deletedByOwner: false
			});
		}
	});

	it('renames the gift when the wish is renamed', async () => {
		await db.doc('groups/gg/households/hL/wishes/w2').update({ name: 'Dik boek' });
		const name = await waitFor(async () => {
			const n = (await db.doc(`${E}/gifts/w2`).get()).data()?.name as string;
			return n === 'Dik boek' ? n : undefined;
		});
		expect(name).toBe('Dik boek');
	});

	it('copies "for whom" to the gift when it changes on the wish', async () => {
		await db.doc('groups/gg/households/hL/wishes/w2').update({ forWhom: 'Lucas' });
		const forWhom = await waitFor(async () => {
			const f = (await db.doc(`${E}/gifts/w2`).get()).data()?.forWhom as string | undefined;
			return f === 'Lucas' ? f : undefined;
		});
		expect(forWhom).toBe('Lucas');
	});

	it('keeps the gift as "wish deleted" and removes the claim when a taken wish is deleted', async () => {
		await db.doc('groups/gg/households/hL/wishes/w1').delete();
		const gift = await waitFor(async () => {
			const g = (await db.doc(`${E}/gifts/w1`).get()).data();
			return g?.deletedByOwner === true ? g : undefined;
		});
		expect(gift).toMatchObject({
			deletedByOwner: true,
			wishId: null,
			name: 'Plant',
			buyerHouseholdId: 'hA'
		});
		expect((await db.doc(`${E}/claims/w1`).get()).exists).toBe(false);
	});
});
