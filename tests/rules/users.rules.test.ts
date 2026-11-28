import { readFileSync } from 'node:fs';
import {
	assertFails,
	assertSucceeds,
	initializeTestEnvironment,
	type RulesTestEnvironment
} from '@firebase/rules-unit-testing';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-esint',
		firestore: { rules: readFileSync('firestore.rules', 'utf8') }
	});
});

afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const anna = () => env.authenticatedContext('anna').firestore();
const tom = () => env.authenticatedContext('tom').firestore();
const guest = () => env.unauthenticatedContext().firestore();

const newProfile = (displayName = 'Anna') => ({
	displayName,
	photoUrl: 'https://lh3.googleusercontent.com/a/photo',
	createdAt: serverTimestamp(),
	updatedAt: serverTimestamp()
});

async function seedAnna() {
	await env.withSecurityRulesDisabled(async (ctx) => {
		await setDoc(doc(ctx.firestore(), 'users/anna'), {
			displayName: 'Anna',
			photoUrl: null,
			createdAt: new Date(),
			updatedAt: new Date()
		});
	});
}

describe('users/{uid}', () => {
	it('lets a user create their own profile', async () => {
		await assertSucceeds(setDoc(doc(anna(), 'users/anna'), newProfile()));
	});

	it("blocks creating someone else's profile", async () => {
		await assertFails(setDoc(doc(tom(), 'users/anna'), newProfile()));
	});

	it('blocks extra fields such as an e-mail address', async () => {
		await assertFails(
			setDoc(doc(anna(), 'users/anna'), { ...newProfile(), email: 'anna@example.com' })
		);
	});

	it('requires a non-empty name of at most 50 characters', async () => {
		await assertFails(setDoc(doc(anna(), 'users/anna'), newProfile('   ')));
		await assertFails(setDoc(doc(anna(), 'users/anna'), newProfile('x'.repeat(51))));
	});

	it('only accepts https photo URLs', async () => {
		await assertFails(
			setDoc(doc(anna(), 'users/anna'), { ...newProfile(), photoUrl: 'javascript:alert(1)' })
		);
	});

	it('lets signed-in users read profiles, but not guests', async () => {
		await seedAnna();
		await assertSucceeds(getDoc(doc(tom(), 'users/anna')));
		await assertFails(getDoc(doc(guest(), 'users/anna')));
	});

	it('lets a user rename themselves', async () => {
		await seedAnna();
		await assertSucceeds(
			updateDoc(doc(anna(), 'users/anna'), { displayName: 'Mama', updatedAt: serverTimestamp() })
		);
	});

	it('blocks renaming someone else', async () => {
		await seedAnna();
		await assertFails(
			updateDoc(doc(tom(), 'users/anna'), { displayName: 'Ha!', updatedAt: serverTimestamp() })
		);
	});

	it('blocks changing createdAt or deleting the profile', async () => {
		await seedAnna();
		await assertFails(
			updateDoc(doc(anna(), 'users/anna'), {
				createdAt: serverTimestamp(),
				updatedAt: serverTimestamp()
			})
		);
		await assertFails(deleteDoc(doc(anna(), 'users/anna')));
	});

	it('denies unknown collections', async () => {
		await assertFails(getDoc(doc(anna(), 'secrets/x')));
	});
});
