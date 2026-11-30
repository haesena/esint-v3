import { readFileSync } from 'node:fs';
import {
	assertFails,
	assertSucceeds,
	initializeTestEnvironment,
	type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import { afterAll, beforeAll, describe, it } from 'vitest';

// Storage rules look up the group in Firestore (cross-service rules): same project as the
// emulators, so the storage emulator finds the Firestore data. No other test file may use (and
// clear) this project: the files run in parallel.
let env: RulesTestEnvironment;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-esint',
		firestore: { rules: readFileSync('firestore.rules', 'utf8') },
		storage: { rules: readFileSync('storage.rules', 'utf8') }
	});
	await env.withSecurityRulesDisabled(async (ctx) => {
		const db = ctx.firestore();
		await setDoc(doc(db, 'groups/gs'), {
			name: 'F',
			description: '',
			accounts: { uAnna: 'anna', uLies: 'lies', uTom: 'tom' },
			archivists: ['lies']
		});
		for (const [id, role] of [
			['anna', 'admin'],
			['lies', 'member'],
			['tom', 'member']
		]) {
			await setDoc(doc(db, `groups/gs/members/${id}`), { displayName: id, role });
		}
	});
});
afterAll(() => env.cleanup());

const as = (uid: string) => env.authenticatedContext(uid).storage();
const PATH = 'groups/gs/archive/p1/original.jpg';
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

describe('scans of archived poems', () => {
	it('admins and archivists upload; everyone in the group views; others nothing', async () => {
		await assertFails(uploadBytes(ref(as('uTom'), PATH), jpeg, { contentType: 'image/jpeg' }));
		await assertSucceeds(uploadBytes(ref(as('uLies'), PATH), jpeg, { contentType: 'image/jpeg' }));
		await assertSucceeds(
			uploadBytes(ref(as('uAnna'), 'groups/gs/archive/p2/original.pdf'), jpeg, {
				contentType: 'application/pdf'
			})
		);
		await assertSucceeds(getBytes(ref(as('uTom'), PATH)));
		await assertFails(getBytes(ref(as('stranger'), PATH)));
		await assertFails(getBytes(ref(env.unauthenticatedContext().storage(), PATH)));
	});

	it('only photos (JPEG) and PDFs, only in the archive folder', async () => {
		await assertFails(
			uploadBytes(ref(as('uLies'), 'groups/gs/archive/p3/x.html'), jpeg, {
				contentType: 'text/html'
			})
		);
		await assertFails(
			uploadBytes(ref(as('uLies'), 'groups/gs/other/x.jpg'), jpeg, { contentType: 'image/jpeg' })
		);
	});

	it('admins and archivists delete', async () => {
		await assertFails(deleteObject(ref(as('uTom'), PATH)));
		await assertSucceeds(deleteObject(ref(as('uLies'), PATH)));
	});
});

describe("scans of this year's poems", () => {
	const E = 'groups/gs/events/sint';
	beforeAll(() =>
		env.withSecurityRulesDisabled(async (ctx) => {
			const db = ctx.firestore();
			for (const [id, hid] of [
				['anna', 'hA'],
				['lies', 'hL'],
				['tom', 'hA']
			]) {
				await setDoc(doc(db, `groups/gs/members/${id}`), {
					displayName: id,
					householdId: hid,
					role: id === 'anna' ? 'admin' : 'member'
				});
			}
			await setDoc(doc(db, `${E}/poems/p1`), { authorHouseholdId: 'hA', text: 'x' });
			await setDoc(doc(db, `${E}/secretPoems/s1`), { ownerUid: 'uAnna', text: 'x' });
		})
	);

	it('are as private as the poem: the writing household only', async () => {
		const path = `${E}/poems/p1/original.jpg`;
		await assertSucceeds(uploadBytes(ref(as('uAnna'), path), jpeg, { contentType: 'image/jpeg' }));
		await assertSucceeds(getBytes(ref(as('uTom'), path)));
		await assertFails(getBytes(ref(as('uLies'), path)));
		await assertFails(uploadBytes(ref(as('uLies'), path), jpeg, { contentType: 'image/jpeg' }));
		await assertFails(
			uploadBytes(ref(as('uAnna'), `${E}/poems/missing/original.jpg`), jpeg, {
				contentType: 'image/jpeg'
			})
		);
	});

	it('secret poems: only the writer', async () => {
		const path = `${E}/secretPoems/s1/original.pdf`;
		await assertSucceeds(
			uploadBytes(ref(as('uAnna'), path), jpeg, { contentType: 'application/pdf' })
		);
		await assertFails(getBytes(ref(as('uTom'), path)));
		await assertSucceeds(deleteObject(ref(as('uAnna'), path)));
	});
});
