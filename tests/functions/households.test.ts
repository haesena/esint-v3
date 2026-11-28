/**
 * Integration tests for functions/src/households.ts against the emulators
 * (run with: npm run test:functions).
 */
import {
	deleteApp as deleteAdminApp,
	getApps as getAdminApps,
	initializeApp as initAdmin
} from 'firebase-admin/app';
import { Timestamp, getFirestore as adminFirestore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT = 'demo-esint';
const admin = getAdminApps()[0] ?? initAdmin({ projectId: PROJECT });
const db = adminFirestore(admin);
const clientApps: FirebaseApp[] = [];

let counter = 0;
/** A logged-in client for a fresh account; returns its uid and a callable helper. */
async function client() {
	const app = initializeApp({ apiKey: 'demo', projectId: PROJECT }, `c${counter++}`);
	clientApps.push(app);
	const auth = getAuth(app);
	connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
	const functions = getFunctions(app, 'europe-west1');
	connectFunctionsEmulator(functions, '127.0.0.1', 5001);
	const { user } = await createUserWithEmailAndPassword(
		auth,
		`u${Date.now()}${counter}@example.com`,
		'geheim123'
	);
	const call = async <T = Record<string, unknown>>(name: string, data: object) =>
		(await httpsCallable(functions, name)(data)).data as T;
	return { uid: user.uid, call };
}

const errorCode = async (p: Promise<unknown>) => {
	try {
		await p;
		return 'no error';
	} catch (e) {
		return String((e as { code?: string }).code);
	}
};

afterAll(async () => {
	await Promise.all(clientApps.map((a) => deleteApp(a)));
	await deleteAdminApp(admin);
});

const g = 'g1';
const doc = (path: string) => db.doc(`groups/${g}/${path}`);
const data = async (path: string) => (await doc(path).get()).data();

let anna: Awaited<ReturnType<typeof client>>;
let tom: Awaited<ReturnType<typeof client>>;
let lies: Awaited<ReturnType<typeof client>>;

beforeEach(async () => {
	await fetch(
		`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
		{ method: 'DELETE' }
	);
	[anna, tom, lies] = await Promise.all([client(), client(), client()]);
	const member = (name: string, householdId: string, uid: string) => ({
		displayName: name,
		photoUrl: null,
		role: 'member',
		householdId,
		uid
	});
	await db.doc(`groups/${g}`).set({
		name: 'Familie',
		description: '',
		accounts: { [anna.uid]: 'anna', [tom.uid]: 'tom', [lies.uid]: 'lies' }
	});
	await doc('members/anna').set(member('Anna', 'hA', anna.uid));
	await doc('members/tom').set(member('Tom', 'hT', tom.uid));
	await doc('members/lies').set(member('Lies', 'hL', lies.uid));
	await doc('households/hA').set({ name: 'Anna', listName: 'Lijst van Anna', memberIds: ['anna'] });
	await doc('households/hT').set({ name: 'Tom', listName: 'Lijst van Tom', memberIds: ['tom'] });
	await doc('households/hL').set({ name: 'Lies', listName: 'Lijst van Lies', memberIds: ['lies'] });
	await doc('households/hA/wishes/a1').set({
		name: 'Boek',
		url: null,
		urlTitle: null,
		createdBy: 'anna'
	});
	await doc('households/hT/wishes/t1').set({
		name: 'Fiets',
		url: null,
		urlTitle: null,
		createdBy: 'tom'
	});
	await doc('households/hT/wishes/t1/history/h1').set({
		name: 'Oude fiets',
		url: null,
		urlTitle: null,
		changedAt: '2017-11-01'
	});
	await doc('households/hT/wishes/t2').set({
		name: 'Sjaal',
		url: null,
		urlTitle: null,
		createdBy: 'tom'
	});
	await doc('households/hL/wishes/l1').set({
		name: 'Plant',
		url: null,
		urlTitle: null,
		createdBy: 'lies'
	});
	await doc('events/e1').set({ title: 'Sint', status: 'archived' });
	const gift = (buyer: string, recipient: string, wishId: string) => ({
		buyerHouseholdId: buyer,
		recipientHouseholdId: recipient,
		wishId,
		name: wishId,
		manual: false,
		deletedByOwner: false
	});
	await doc('events/e1/gifts/tomForAnna').set(gift('hT', 'hA', 'a1'));
	await doc('events/e1/claims/a1').set({ recipientHouseholdId: 'hA', wishId: 'a1' });
	await doc('events/e1/gifts/tomForLies').set(gift('hT', 'hL', 'l1'));
	await doc('events/e1/claims/l1').set({ recipientHouseholdId: 'hL', wishId: 'l1' });
	await doc('events/e1/gifts/annaForTom').set(gift('hA', 'hT', 't2'));
	await doc('events/e1/claims/t2').set({ recipientHouseholdId: 'hT', wishId: 't2' });
	await doc('events/e1/gifts/annaForTom').set(gift('hA', 'hT', 't2'));
	await doc('events/e1/claims/t2').set({ recipientHouseholdId: 'hT', wishId: 't2' });
	await doc('events/e1/gifts/liesForTom').set(gift('hL', 'hT', 't1'));
	await doc('events/e1/claims/t1').set({ recipientHouseholdId: 'hT', wishId: 't1' });
});

describe('household invite and join', () => {
	it('merges the joining household into the inviting one, without spoilers', async () => {
		const { inviteId } = await anna.call<{ inviteId: string }>('createHouseholdInvite', {
			groupId: g
		});
		const invite = (await db.doc(`invites/${inviteId}`).get()).data();
		expect(invite).toMatchObject({
			type: 'household',
			groupId: g,
			householdId: 'hA',
			createdByName: 'Anna'
		});

		const res = await tom.call('joinHousehold', { inviteId });
		expect(res).toMatchObject({
			status: 'joined',
			householdId: 'hA',
			movedWishes: 2,
			removedSpoilers: 2
		});

		expect(await data('households/hA')).toMatchObject({
			memberIds: ['anna', 'tom'],
			name: 'Anna & Tom',
			listName: 'Lijst van Anna'
		});
		expect(await data('households/hT')).toBeUndefined();
		expect(await data('members/tom')).toMatchObject({ householdId: 'hA' });
		// Tom's wishes (with history) moved to the shared list.
		expect(await data('households/hA/wishes/t1')).toMatchObject({ name: 'Fiets' });
		expect(await data('households/hA/wishes/t1/history/h1')).toMatchObject({ name: 'Oude fiets' });
		expect(await data('households/hT/wishes/t1')).toBeUndefined();
		// Tom had bought Anna's wish: gift and "taken" marker are gone (no spoiler).
		expect(await data('events/e1/gifts/tomForAnna')).toBeUndefined();
		expect(await data('events/e1/claims/a1')).toBeUndefined();
		// Anna had bought Tom's Sjaal: also a spoiler now that they share a list.
		expect(await data('events/e1/gifts/annaForTom')).toBeUndefined();
		expect(await data('events/e1/claims/t2')).toBeUndefined();
		// Tom's gift for Lies now belongs to the couple.
		expect(await data('events/e1/gifts/tomForLies')).toMatchObject({ buyerHouseholdId: 'hA' });
		// Lies' gift for Tom (and the marker) now point at the couple.
		expect(await data('events/e1/gifts/liesForTom')).toMatchObject({ recipientHouseholdId: 'hA' });
		expect(await data('events/e1/claims/t1')).toMatchObject({ recipientHouseholdId: 'hA' });

		expect(await tom.call('joinHousehold', { inviteId })).toMatchObject({ status: 'already' });
	});

	it('lets someone outside the group join straight into the household', async () => {
		const { inviteId } = await anna.call<{ inviteId: string }>('createHouseholdInvite', {
			groupId: g
		});
		const oma = await client();
		await oma.call('joinHousehold', {
			inviteId,
			profile: { displayName: 'Oma', photoUrl: 'javascript:x' }
		});
		const group = (await db.doc(`groups/${g}`).get()).data();
		const mid = (group?.accounts as Record<string, string>)[oma.uid];
		expect(await data(`members/${mid}`)).toMatchObject({
			displayName: 'Oma',
			photoUrl: null,
			role: 'member',
			householdId: 'hA',
			uid: oma.uid
		});
		expect(await data('households/hA')).toMatchObject({
			memberIds: ['anna', mid],
			name: 'Anna & Oma'
		});
	});

	it('keeps the old household when someone else is still on it', async () => {
		await doc('households/hT').update({ memberIds: ['tom', 'lies'], name: 'Tom & Lies' });
		await doc('members/lies').update({ householdId: 'hT' });
		const { inviteId } = await anna.call<{ inviteId: string }>('createHouseholdInvite', {
			groupId: g
		});
		const res = await tom.call('joinHousehold', { inviteId });
		expect(res).toMatchObject({ movedWishes: 0, removedSpoilers: 0 });
		expect(await data('households/hT')).toMatchObject({ memberIds: ['lies'], name: 'Lies' });
		expect(await data('households/hT/wishes/t1')).toMatchObject({ name: 'Fiets' });
	});

	it('refuses expired, revoked and non-household invites', async () => {
		const { inviteId } = await anna.call<{ inviteId: string }>('createHouseholdInvite', {
			groupId: g
		});
		await db
			.doc(`invites/${inviteId}`)
			.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
		expect(await errorCode(tom.call('joinHousehold', { inviteId }))).toBe(
			'functions/failed-precondition'
		);
		await db.doc('invites/groupInvite').set({
			groupId: g,
			memberId: null,
			revoked: false,
			expiresAt: Timestamp.fromMillis(Date.now() + 1e6)
		});
		expect(await errorCode(tom.call('joinHousehold', { inviteId: 'groupInvite' }))).toBe(
			'functions/not-found'
		);
	});

	it('only lets group members create household invites', async () => {
		const stranger = await client();
		expect(await errorCode(stranger.call('createHouseholdInvite', { groupId: g }))).toBe(
			'functions/permission-denied'
		);
	});
});

describe('leaving a household', () => {
	beforeEach(async () => {
		const { inviteId } = await anna.call<{ inviteId: string }>('createHouseholdInvite', {
			groupId: g
		});
		await tom.call('joinHousehold', { inviteId });
	});

	it('gives the leaver an empty list and keeps the shared list with the others', async () => {
		const res = await tom.call<{ householdId: string }>('leaveHousehold', {
			groupId: g,
			listName: 'Verlanglijst van Tom'
		});
		expect(await data('members/tom')).toMatchObject({ householdId: res.householdId });
		expect(await data(`households/${res.householdId}`)).toEqual({
			name: 'Tom',
			listName: 'Verlanglijst van Tom',
			memberIds: ['tom']
		});
		expect(await data('households/hA')).toMatchObject({ memberIds: ['anna'], name: 'Anna' });
		expect(await data('households/hA/wishes/t1')).toMatchObject({ name: 'Fiets' });
	});

	it('lets a household member remove someone else from their own household only', async () => {
		expect(await errorCode(lies.call('leaveHousehold', { groupId: g, memberId: 'anna' }))).toBe(
			'functions/permission-denied'
		);
		await anna.call('leaveHousehold', { groupId: g, memberId: 'tom' });
		expect(await data('households/hA')).toMatchObject({ memberIds: ['anna'] });
	});

	it('refuses when you are the last one on the list', async () => {
		await tom.call('leaveHousehold', { groupId: g });
		expect(await errorCode(anna.call('leaveHousehold', { groupId: g }))).toBe(
			'functions/failed-precondition'
		);
	});
});

describe('leaving a group', () => {
	it('alone on your list: list, wishes and your gifts go; gifts for you stay with the buyers', async () => {
		await tom.call('leaveGroup', { groupId: g });
		expect((await db.doc(`groups/${g}`).get()).data()?.accounts).not.toHaveProperty(tom.uid);
		expect(await data('members/tom')).toBeUndefined();
		expect(await data('households/hT')).toBeUndefined();
		expect(await data('households/hT/wishes/t1')).toBeUndefined();
		expect(await data('households/hT/wishes/t1/history/h1')).toBeUndefined();
		// Tom's gifts are gone and those wishes are free again.
		expect(await data('events/e1/gifts/tomForAnna')).toBeUndefined();
		expect(await data('events/e1/claims/a1')).toBeUndefined();
		expect(await data('events/e1/claims/l1')).toBeUndefined();
		// What others bought for Tom stays, marked as deleted.
		expect(await data('events/e1/gifts/annaForTom')).toMatchObject({
			deletedByOwner: true,
			wishId: null
		});
		expect(await data('events/e1/claims/t2')).toBeUndefined();
		expect(await errorCode(tom.call('leaveGroup', { groupId: g }))).toBe(
			'functions/permission-denied'
		);
	});

	it('on a shared list: the list stays with your partner', async () => {
		const { inviteId } = await anna.call<{ inviteId: string }>('createHouseholdInvite', {
			groupId: g
		});
		await tom.call('joinHousehold', { inviteId });
		await tom.call('leaveGroup', { groupId: g });
		expect(await data('households/hA')).toMatchObject({ memberIds: ['anna'], name: 'Anna' });
		expect(await data('households/hA/wishes/t1')).toMatchObject({ name: 'Fiets' });
		expect(await data('members/tom')).toBeUndefined();
	});

	it('the last admin leaving makes someone else admin', async () => {
		await doc('members/anna').update({ role: 'admin' });
		await anna.call('leaveGroup', { groupId: g });
		const roles = await Promise.all(
			['tom', 'lies'].map(async (m) => String((await data(`members/${m}`))?.role))
		);
		expect(roles).toContain('admin');
	});

	it('the last member leaving deletes the group', async () => {
		await db
			.doc('groups/solo')
			.set({ name: 'Solo', description: '', accounts: { [lies.uid]: 'lies' } });
		await db
			.doc('groups/solo/members/lies')
			.set({ displayName: 'Lies', role: 'admin', householdId: 'hL', uid: lies.uid });
		await db
			.doc('groups/solo/households/hL')
			.set({ name: 'Lies', listName: 'L', memberIds: ['lies'] });
		await db.doc('invites/soloInvite').set({ groupId: 'solo', groupName: 'Solo' });
		expect(await lies.call('leaveGroup', { groupId: 'solo' })).toEqual({ status: 'deleted' });
		expect((await db.doc('groups/solo').get()).exists).toBe(false);
		expect((await db.doc('groups/solo/households/hL').get()).exists).toBe(false);
		expect((await db.doc('invites/soloInvite').get()).exists).toBe(false);
	});
});
