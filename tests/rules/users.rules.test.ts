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
		projectId: 'demo-esint-users',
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

	it('lets a user choose a supported language only', async () => {
		await seedAnna();
		await assertSucceeds(
			updateDoc(doc(anna(), 'users/anna'), { language: 'de', updatedAt: serverTimestamp() })
		);
		await assertFails(
			updateDoc(doc(anna(), 'users/anna'), { language: 'xx', updatedAt: serverTimestamp() })
		);
	});

	it('lets a user remember their active group', async () => {
		await seedAnna();
		await assertSucceeds(
			updateDoc(doc(anna(), 'users/anna'), { activeGroupId: 'g1', updatedAt: serverTimestamp() })
		);
		await assertFails(
			updateDoc(doc(anna(), 'users/anna'), { activeGroupId: 42, updatedAt: serverTimestamp() })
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

	it('AI usage per account is readable by the superadmin only', async () => {
		await env.withSecurityRulesDisabled((ctx) =>
			setDoc(doc(ctx.firestore(), 'aiUsage/anna'), { count: 3 })
		);
		const boss = env.authenticatedContext('boss', { superadmin: true }).firestore();
		await assertFails(getDoc(doc(anna(), 'aiUsage/anna')));
		await assertSucceeds(getDoc(doc(boss, 'aiUsage/anna')));
		await assertFails(setDoc(doc(boss, 'aiUsage/x'), { count: 1 }));
	});

	it('denies unknown collections', async () => {
		await assertFails(getDoc(doc(anna(), 'secrets/x')));
	});
});

describe('users/{uid}/private/account', () => {
	const path = 'users/anna/private/account';
	const annaWithEmail = () =>
		env.authenticatedContext('anna', { email: 'anna@example.com' }).firestore();

	it('lets a user register and remove their own devices for notifications only', async () => {
		await seedAnna();
		const dev = 'users/anna/devices/d1';
		await assertSucceeds(
			setDoc(doc(anna(), dev), { token: 'tok-123', updatedAt: serverTimestamp() })
		);
		await assertSucceeds(getDoc(doc(anna(), dev)));
		await assertFails(getDoc(doc(env.authenticatedContext('bob').firestore(), dev)));
		await assertFails(
			setDoc(doc(env.authenticatedContext('bob').firestore(), 'users/anna/devices/d2'), {
				token: 'x',
				updatedAt: serverTimestamp()
			})
		);
		await assertFails(
			setDoc(doc(anna(), 'users/anna/devices/d3'), {
				token: 'x',
				updatedAt: serverTimestamp(),
				extra: true
			})
		);
		await assertSucceeds(deleteDoc(doc(anna(), dev)));
	});

	it('lets a user store their own login e-mail', async () => {
		await assertSucceeds(setDoc(doc(annaWithEmail(), path), { email: 'anna@example.com' }));
	});

	it('rejects a different e-mail than the login e-mail', async () => {
		await assertFails(setDoc(doc(annaWithEmail(), path), { email: 'other@example.com' }));
	});

	it('is readable by the user and the superadmin only', async () => {
		await env.withSecurityRulesDisabled((ctx) =>
			setDoc(doc(ctx.firestore(), path), { email: 'anna@example.com' })
		);
		await assertSucceeds(getDoc(doc(anna(), path)));
		await assertSucceeds(
			getDoc(doc(env.authenticatedContext('boss', { superadmin: true }).firestore(), path))
		);
		await assertFails(getDoc(doc(tom(), path)));
	});
});
