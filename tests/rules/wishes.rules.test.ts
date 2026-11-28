import { readFileSync } from 'node:fs';
import {
	assertFails,
	assertSucceeds,
	initializeTestEnvironment,
	type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-esint-wishes',
		firestore: { rules: readFileSync('firestore.rules', 'utf8') }
	});
});
afterAll(() => env.cleanup());

// Household hA = Anna + Tom (shared list), hL = Lies.
beforeEach(async () => {
	await env.clearFirestore();
	await env.withSecurityRulesDisabled(async (ctx) => {
		const db = ctx.firestore();
		const set = (path: string, data: object) => setDoc(doc(db, path), data);
		await set('groups/g1', {
			name: 'Familie',
			description: '',
			accounts: { uAnna: 'anna', uTom: 'tom', uLies: 'lies' }
		});
		const m = (householdId: string, uid: string) => ({
			displayName: uid,
			photoUrl: null,
			role: 'member',
			householdId,
			uid
		});
		await set('groups/g1/members/anna', m('hA', 'uAnna'));
		await set('groups/g1/members/tom', m('hA', 'uTom'));
		await set('groups/g1/members/lies', m('hL', 'uLies'));
		await set('groups/g1/households/hA', {
			name: 'Anna & Tom',
			listName: 'L',
			memberIds: ['anna', 'tom']
		});
		await set('groups/g1/households/hL', { name: 'Lies', listName: 'L', memberIds: ['lies'] });
		await set('groups/g1/households/hA/wishes/w1', {
			name: 'Boek',
			url: null,
			urlTitle: null,
			createdBy: 'anna',
			preview: { title: 'x', image: null, siteName: null }
		});
	});
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const wish = (over: object = {}) => ({
	name: 'Fiets',
	url: 'https://example.com/fiets',
	urlTitle: null,
	createdBy: 'tom',
	createdAt: serverTimestamp(),
	updatedAt: serverTimestamp(),
	...over
});

describe('wishes', () => {
	it('lets both partners add wishes to their shared list', async () => {
		await assertSucceeds(setDoc(doc(as('uTom'), 'groups/g1/households/hA/wishes/new'), wish()));
		await assertSucceeds(
			setDoc(
				doc(as('uAnna'), 'groups/g1/households/hA/wishes/new2'),
				wish({ createdBy: 'anna', url: null })
			)
		);
	});

	it("refuses adding to someone else's list or as someone else", async () => {
		await assertFails(
			setDoc(doc(as('uLies'), 'groups/g1/households/hA/wishes/new'), wish({ createdBy: 'lies' }))
		);
		await assertFails(
			setDoc(doc(as('uTom'), 'groups/g1/households/hA/wishes/new'), wish({ createdBy: 'anna' }))
		);
	});

	it('validates name, link and fields', async () => {
		const path = 'groups/g1/households/hA/wishes/new';
		await assertFails(setDoc(doc(as('uTom'), path), wish({ name: '  ' })));
		await assertFails(setDoc(doc(as('uTom'), path), wish({ url: 'javascript:alert(1)' })));
		await assertFails(setDoc(doc(as('uTom'), path), wish({ preview: { image: 'https://evil' } })));
	});

	it('lets the household edit and delete, but not touch the preview', async () => {
		const w1 = 'groups/g1/households/hA/wishes/w1';
		await assertSucceeds(
			updateDoc(doc(as('uTom'), w1), { name: 'Dik boek', updatedAt: serverTimestamp() })
		);
		await assertFails(
			updateDoc(doc(as('uTom'), w1), { preview: null, updatedAt: serverTimestamp() })
		);
		await assertFails(
			updateDoc(doc(as('uTom'), w1), { createdBy: 'tom', updatedAt: serverTimestamp() })
		);
		await assertFails(
			updateDoc(doc(as('uLies'), w1), { name: 'Hack', updatedAt: serverTimestamp() })
		);
		await assertFails(deleteDoc(doc(as('uLies'), w1)));
		await assertSucceeds(deleteDoc(doc(as('uAnna'), w1)));
	});

	it('keeps history read-only for the app', async () => {
		await assertFails(
			setDoc(doc(as('uAnna'), 'groups/g1/households/hA/wishes/w1/history/h1'), { name: 'fake' })
		);
	});
});
