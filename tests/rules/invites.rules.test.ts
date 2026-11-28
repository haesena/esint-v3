import { readFileSync } from 'node:fs';
import {
	assertFails,
	assertSucceeds,
	initializeTestEnvironment,
	type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
	Timestamp,
	collection,
	deleteField,
	doc,
	getDoc,
	getDocs,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	writeBatch
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-esint-invites',
		firestore: { rules: readFileSync('firestore.rules', 'utf8') }
	});
});
afterAll(() => env.cleanup());

const inDays = (d: number) => Timestamp.fromMillis(Date.now() + d * 86_400_000);
const invite = (over: object = {}) => ({
	groupId: 'g1',
	groupName: 'Familie',
	memberId: null,
	memberName: null,
	createdBy: 'uMama',
	createdByName: 'Mama',
	createdAt: Timestamp.now(),
	expiresAt: inDays(30),
	revoked: false,
	...over
});

// Group g1: Mama (admin, uMama), Alex (member, uAlex), Oma (v2, not linked).
beforeEach(async () => {
	await env.clearFirestore();
	await env.withSecurityRulesDisabled(async (ctx) => {
		const db = ctx.firestore();
		const set = (path: string, data: object) => setDoc(doc(db, path), data);
		await set('groups/g1', {
			name: 'Familie',
			description: '',
			accounts: { uMama: 'mama', uAlex: 'alex' }
		});
		await set('groups/g2', { name: 'Vrienden', description: '', accounts: { uMama: 'mama2' } });
		const m = (role: string, householdId: string, uid: string | null) => ({
			displayName: householdId,
			photoUrl: null,
			role,
			householdId,
			uid
		});
		await set('groups/g1/members/mama', m('admin', 'mama', 'uMama'));
		await set('groups/g1/members/alex', m('member', 'alex', 'uAlex'));
		await set('groups/g1/members/oma', m('member', 'oma', null));
		await set('groups/g2/members/mama2', m('admin', 'mama2', 'uMama'));
		await set('invites/join', invite());
		await set('invites/expired', invite({ expiresAt: inDays(-1) }));
		await set('invites/revoked', invite({ revoked: true }));
		await set('invites/claimOma', invite({ memberId: 'oma', memberName: 'Oma' }));
		await set('invites/otherGroup', invite({ groupId: 'g2', groupName: 'Vrienden' }));
	});
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
type Firestore = Parameters<typeof writeBatch>[0];

function joinBatch(
	db: Firestore,
	uid: string,
	inviteId: string | null,
	opts: { role?: string; extraAccounts?: Record<string, unknown> } = {}
) {
	const b = writeBatch(db);
	b.set(doc(db, 'groups/g1/households/hNew'), {
		name: 'Nieuw',
		listName: 'Lijst',
		memberIds: ['mNew']
	});
	b.set(doc(db, 'groups/g1/members/mNew'), {
		displayName: 'Nieuw',
		photoUrl: null,
		role: opts.role ?? 'member',
		householdId: 'hNew',
		uid,
		inviteId
	});
	b.update(doc(db, 'groups/g1'), { [`accounts.${uid}`]: 'mNew', ...opts.extraAccounts });
	return b.commit();
}

function claimBatch(db: Firestore, uid: string, mid: string, inviteId: string) {
	const b = writeBatch(db);
	b.update(doc(db, `groups/g1/members/${mid}`), { uid, inviteId, claimed: true });
	b.update(doc(db, 'groups/g1'), { [`accounts.${uid}`]: mid });
	return b.commit();
}

function createGroupBatch(
	db: Firestore,
	uid: string,
	over: { role?: string; accounts?: object; createdBy?: string } = {}
) {
	const b = writeBatch(db);
	b.set(doc(db, 'groups/gNew'), {
		name: 'Nieuwe groep',
		description: '',
		accounts: over.accounts ?? { [uid]: 'm1' },
		createdBy: over.createdBy ?? uid,
		createdAt: serverTimestamp()
	});
	b.set(doc(db, 'groups/gNew/members/m1'), {
		displayName: 'Ik',
		photoUrl: null,
		role: over.role ?? 'admin',
		householdId: 'h1',
		uid,
		inviteId: null
	});
	b.set(doc(db, 'groups/gNew/households/h1'), {
		name: 'Ik',
		listName: 'Mijn lijst',
		memberIds: ['m1']
	});
	return b.commit();
}

describe('creating a group', () => {
	it('lets anyone create a group and become its admin', async () => {
		await assertSucceeds(createGroupBatch(as('uNew'), 'uNew'));
		await assertSucceeds(getDoc(doc(as('uNew'), 'groups/gNew')));
	});

	it('refuses adding other accounts, a non-admin creator or a fake createdBy', async () => {
		await assertFails(
			createGroupBatch(as('uNew'), 'uNew', { accounts: { uNew: 'm1', uAlex: 'm2' } })
		);
		await assertFails(createGroupBatch(as('uNew'), 'uNew', { role: 'member' }));
		await assertFails(createGroupBatch(as('uNew'), 'uNew', { createdBy: 'uAlex' }));
	});
});

describe('joining with an invite link', () => {
	it('works with a valid group invite', async () => {
		await assertSucceeds(joinBatch(as('uNew'), 'uNew', 'join'));
		await assertSucceeds(getDoc(doc(as('uNew'), 'groups/g1')));
	});

	it('refuses expired, revoked, other-group, claim or missing invites', async () => {
		for (const inv of ['expired', 'revoked', 'otherGroup', 'claimOma']) {
			await assertFails(joinBatch(as('uNew'), 'uNew', inv));
		}
		await assertFails(joinBatch(as('uNew'), 'uNew', null));
	});

	it('refuses joining as admin, joining twice, or adding someone else', async () => {
		await assertFails(joinBatch(as('uNew'), 'uNew', 'join', { role: 'admin' }));
		await assertFails(joinBatch(as('uAlex'), 'uAlex', 'join'));
		await assertFails(joinBatch(as('uNew'), 'uOther', 'join'));
	});

	it('refuses smuggling in or removing other accounts while joining', async () => {
		await assertFails(
			joinBatch(as('uNew'), 'uNew', 'join', { extraAccounts: { 'accounts.uEvil': 'mNew' } })
		);
		await assertFails(
			joinBatch(as('uNew'), 'uNew', 'join', {
				extraAccounts: { 'accounts.uAlex': deleteField() }
			})
		);
	});
});

describe('claim links', () => {
	it('let the invited person become an unlinked member', async () => {
		await assertSucceeds(claimBatch(as('uOma'), 'uOma', 'oma', 'claimOma'));
		await assertSucceeds(getDoc(doc(as('uOma'), 'groups/g1/households/mama')));
	});

	it('are single use', async () => {
		await assertSucceeds(claimBatch(as('uOma'), 'uOma', 'oma', 'claimOma'));
		await assertFails(claimBatch(as('uThief'), 'uThief', 'oma', 'claimOma'));
	});

	it('only work for the member they were made for', async () => {
		await assertFails(claimBatch(as('uNew'), 'uNew', 'alex', 'claimOma'));
		await assertFails(claimBatch(as('uNew'), 'uNew', 'oma', 'join'));
		await assertFails(claimBatch(as('uAlex'), 'uAlex', 'oma', 'claimOma'));
	});
});

describe('managing invites', () => {
	const newInvite = (over: object = {}) => ({ ...invite(over), createdAt: serverTimestamp() });

	it('lets admins create, list and revoke invites', async () => {
		await assertSucceeds(setDoc(doc(as('uMama'), 'invites/new'), newInvite()));
		await assertSucceeds(
			setDoc(doc(as('uMama'), 'invites/new2'), newInvite({ memberId: 'oma', memberName: 'Oma' }))
		);
		await assertSucceeds(
			getDocs(query(collection(as('uMama'), 'invites'), where('groupId', '==', 'g1')))
		);
		await assertSucceeds(updateDoc(doc(as('uMama'), 'invites/join'), { revoked: true }));
	});

	it('refuses non-admins, long expiry, claim links for linked members and un-revoking', async () => {
		await assertFails(setDoc(doc(as('uAlex'), 'invites/new'), newInvite({ createdBy: 'uAlex' })));
		await assertFails(
			setDoc(doc(as('uMama'), 'invites/new'), newInvite({ expiresAt: inDays(60) }))
		);
		await assertFails(setDoc(doc(as('uMama'), 'invites/new'), newInvite({ memberId: 'alex' })));
		await assertFails(
			getDocs(query(collection(as('uAlex'), 'invites'), where('groupId', '==', 'g1')))
		);
		await assertFails(updateDoc(doc(as('uMama'), 'invites/revoked'), { revoked: false }));
	});

	it('lets anyone logged in open an invite by its id', async () => {
		await assertSucceeds(getDoc(doc(as('uStranger'), 'invites/join')));
		await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'invites/join')));
	});
});

describe('editing a group', () => {
	it('lets admins change name and description only', async () => {
		await assertSucceeds(
			updateDoc(doc(as('uMama'), 'groups/g1'), { name: 'Familie 2026', description: 'Hoi' })
		);
		await assertFails(updateDoc(doc(as('uMama'), 'groups/g1'), { name: '' }));
		await assertFails(updateDoc(doc(as('uMama'), 'groups/g1'), { 'accounts.uX': 'alex' }));
		await assertFails(updateDoc(doc(as('uAlex'), 'groups/g1'), { name: 'Hack' }));
	});
});
