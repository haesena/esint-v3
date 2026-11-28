import { readFileSync } from 'node:fs';
import {
	assertFails,
	assertSucceeds,
	initializeTestEnvironment,
	type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import {
	collection,
	collectionGroup,
	deleteField,
	doc,
	getDoc,
	getDocs,
	query,
	setDoc,
	updateDoc,
	where
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-esint-groups',
		firestore: { rules: readFileSync('firestore.rules', 'utf8') }
	});
});
afterAll(() => env.cleanup());

// Family: household "mama" = Mama + Papa (accounts uMama, uPapa), household "alex" = Alex
// (account uAlex). Oma is migrated but not linked yet. uStranger is in no group.
beforeEach(async () => {
	await env.clearFirestore();
	await env.withSecurityRulesDisabled(async (ctx) => {
		const db = ctx.firestore();
		const set = (path: string, data: object) => setDoc(doc(db, path), data);
		await set('groups/g1', {
			name: 'Familie',
			description: '',
			legacy: true,
			accounts: { uMama: 'mama', uPapa: 'papa', uAlex: 'alex' }
		});
		const member = (householdId: string, uid: string | null, legacyUid: string) => ({
			displayName: legacyUid,
			photoUrl: null,
			role: 'member',
			householdId,
			uid,
			legacyUid
		});
		await set('groups/g1/members/mama', member('mama', 'uMama', 'mama'));
		await set('groups/g1/members/papa', member('mama', 'uPapa', 'papa'));
		await set('groups/g1/members/alex', member('alex', 'uAlex', 'alex'));
		await set('groups/g1/members/oma', member('oma', null, 'oma'));
		await set('groups/g1/households/mama', {
			name: 'M & P',
			listName: 'L',
			memberIds: ['mama', 'papa']
		});
		await set('groups/g1/households/alex', { name: 'A', listName: 'L', memberIds: ['alex'] });
		await set('groups/g1/households/mama/wishes/w1', {
			name: 'Boek',
			url: null,
			urlTitle: null,
			createdBy: 'mama'
		});
		await set('groups/g1/households/mama/wishes/w1/history/h1', {
			name: 'Oud',
			url: null,
			urlTitle: null,
			changedAt: null
		});
		await set('groups/g1/events/v2-archive', {
			title: 'Archief',
			status: 'archived',
			legacy: true
		});
		await set('groups/g1/events/v2-archive/claims/w1', {
			recipientHouseholdId: 'mama',
			wishId: 'w1'
		});
		await set('groups/g1/events/v2-archive/claims/w3', {
			recipientHouseholdId: 'alex',
			wishId: 'w3'
		});
		await set('groups/g1/events/v2-archive/gifts/gA', {
			buyerHouseholdId: 'alex',
			recipientHouseholdId: 'mama',
			wishId: 'w1',
			name: 'Boek',
			manual: false,
			deletedByOwner: false
		});
		await set('groups/g1/events/v2-archive/gifts/gC', {
			buyerHouseholdId: 'mama',
			recipientHouseholdId: 'alex',
			wishId: 'w3',
			name: 'Lego',
			manual: false,
			deletedByOwner: false
		});
	});
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const superadmin = () => env.authenticatedContext('uSuper', { superadmin: true }).firestore();
const archive = 'groups/g1/events/v2-archive';

describe('group membership', () => {
	it('lets linked members read the group, members, households, wishes and history', async () => {
		const db = as('uAlex');
		await assertSucceeds(getDoc(doc(db, 'groups/g1')));
		await assertSucceeds(getDocs(collection(db, 'groups/g1/members')));
		await assertSucceeds(getDocs(collection(db, 'groups/g1/households')));
		await assertSucceeds(getDocs(collection(db, 'groups/g1/households/mama/wishes')));
		await assertSucceeds(getDocs(collection(db, 'groups/g1/households/mama/wishes/w1/history')));
		await assertSucceeds(getDoc(doc(db, archive)));
	});

	it('keeps strangers out', async () => {
		const db = as('uStranger');
		await assertFails(getDoc(doc(db, 'groups/g1')));
		await assertFails(getDocs(collection(db, 'groups/g1/members')));
		await assertFails(getDocs(collection(db, 'groups/g1/households')));
		await assertFails(getDocs(collection(db, 'groups/g1/households/mama/wishes')));
		await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'groups/g1')));
	});

	it('lets a user find their own memberships with a collection-group query', async () => {
		await assertSucceeds(
			getDocs(query(collectionGroup(as('uAlex'), 'members'), where('uid', '==', 'uAlex')))
		);
		await assertFails(getDocs(collectionGroup(as('uAlex'), 'members')));
	});

	it('does not let members change group data (yet)', async () => {
		await assertFails(updateDoc(doc(as('uMama'), 'groups/g1'), { name: 'Hack' }));
		await assertFails(updateDoc(doc(as('uMama'), 'groups/g1/members/oma'), { uid: 'uMama' }));
		await assertFails(
			setDoc(doc(as('uMama'), 'groups/g1/households/mama/wishes/w9'), { name: 'x' })
		);
	});
});

describe('surprise protection', () => {
	it('hides claims on your own household, also from your partner', async () => {
		await assertFails(getDoc(doc(as('uMama'), `${archive}/claims/w1`)));
		await assertFails(getDoc(doc(as('uPapa'), `${archive}/claims/w1`)));
		await assertSucceeds(getDoc(doc(as('uAlex'), `${archive}/claims/w1`)));
	});

	it('allows listing claims only for other households', async () => {
		const claims = collection(as('uMama'), `${archive}/claims`);
		await assertSucceeds(getDocs(query(claims, where('recipientHouseholdId', '==', 'alex'))));
		await assertFails(getDocs(query(claims, where('recipientHouseholdId', '==', 'mama'))));
		await assertFails(getDocs(claims));
	});

	it('shares gifts within the buying household only', async () => {
		await assertSucceeds(getDoc(doc(as('uMama'), `${archive}/gifts/gC`)));
		await assertSucceeds(getDoc(doc(as('uPapa'), `${archive}/gifts/gC`)));
		await assertFails(getDoc(doc(as('uAlex'), `${archive}/gifts/gC`)));
		await assertFails(getDoc(doc(as('uMama'), `${archive}/gifts/gA`)));
		const gifts = collection(as('uPapa'), `${archive}/gifts`);
		await assertSucceeds(getDocs(query(gifts, where('buyerHouseholdId', '==', 'mama'))));
		await assertFails(getDocs(gifts));
	});
});

describe('superadmin', () => {
	it('can see groups, members and households, but no wishes, gifts or claims', async () => {
		const db = superadmin();
		await assertSucceeds(getDoc(doc(db, 'groups/g1')));
		await assertSucceeds(getDocs(collectionGroup(db, 'members')));
		await assertSucceeds(getDocs(collection(db, 'groups/g1/households')));
		await assertFails(getDocs(collection(db, 'groups/g1/households/mama/wishes')));
		await assertFails(getDoc(doc(db, 'groups/g1/households/mama/wishes/w1')));
		await assertFails(getDoc(doc(db, `${archive}/gifts/gA`)));
		await assertFails(getDoc(doc(db, `${archive}/claims/w1`)));
	});

	it('can link and unlink an account', async () => {
		const db = superadmin();
		await assertSucceeds(updateDoc(doc(db, 'groups/g1/members/oma'), { uid: 'uOma' }));
		await assertSucceeds(updateDoc(doc(db, 'groups/g1'), { 'accounts.uOma': 'oma' }));
		await assertSucceeds(updateDoc(doc(db, 'groups/g1/members/oma'), { uid: null }));
		await assertSucceeds(updateDoc(doc(db, 'groups/g1'), { 'accounts.uOma': deleteField() }));
	});

	it('cannot change anything else while linking', async () => {
		const db = superadmin();
		await assertFails(updateDoc(doc(db, 'groups/g1/members/oma'), { uid: 'uOma', role: 'admin' }));
		await assertFails(updateDoc(doc(db, 'groups/g1'), { name: 'Andere naam' }));
	});

	it('is not granted by a self-made claim name', async () => {
		const fake = env.authenticatedContext('uFake', { superadmin: 'yes' }).firestore();
		await assertFails(getDocs(collectionGroup(fake, 'members')));
	});
});

describe('admin/migration-report', () => {
	beforeEach(() =>
		env.withSecurityRulesDisabled((ctx) =>
			setDoc(doc(ctx.firestore(), 'admin/migration-report'), { issues: [] })
		)
	);

	it('is readable by the superadmin only and writable by nobody in the app', async () => {
		await assertSucceeds(getDoc(doc(superadmin(), 'admin/migration-report')));
		await assertFails(getDoc(doc(as('uMama'), 'admin/migration-report')));
		await assertFails(setDoc(doc(superadmin(), 'admin/migration-report'), { issues: [] }));
	});
});
