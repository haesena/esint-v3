import { isLocale, type Locale } from './i18n/index.svelte';
import type { User } from 'firebase/auth';
import {
	doc,
	onSnapshot,
	runTransaction,
	serverTimestamp,
	setDoc,
	updateDoc,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './firebase';

/** Public profile in `users/{uid}`, readable by other logged-in family members. No e-mail here. */
export interface Profile {
	displayName: string;
	photoUrl: string | null;
	/** Preferred app language; null = follow the device. */
	language: Locale | null;
	/** Group shown on the start page: the one opened last. */
	activeGroupId: string | null;
}

export const MAX_NAME_LENGTH = 50;

const userDoc = (uid: string) => doc(db, 'users', uid);

/** Name to start with when the account has none yet (e-mail sign-up before the name is set). */
export function fallbackName(user: Pick<User, 'displayName' | 'email'>): string {
	const name = user.displayName?.trim() || user.email?.split('@')[0] || 'Sint';
	return name.slice(0, MAX_NAME_LENGTH);
}

/**
 * Make sure `users/{uid}` exists. Runs on every login but only writes once: a name the
 * user changed in the app is never overwritten by the Google name again (a v2 bug).
 */
export async function ensureProfile(user: User): Promise<void> {
	const ref = userDoc(user.uid);
	await runTransaction(db, async (tx) => {
		const snap = await tx.get(ref);
		if (snap.exists()) return;
		tx.set(ref, {
			displayName: fallbackName(user),
			photoUrl: user.photoURL ?? null,
			createdAt: serverTimestamp(),
			updatedAt: serverTimestamp()
		});
	});
}

/**
 * E-mail in `users/{uid}/private/account`: readable only by the user and the superadmin
 * (to recognise accounts when linking v2 members). Not visible to other family members.
 */
export async function savePrivateEmail(user: User): Promise<void> {
	if (!user.email) return;
	await setDoc(doc(db, 'users', user.uid, 'private', 'account'), { email: user.email });
}

/** Set the name chosen during e-mail sign-up (overrides the fallback name). */
export function setInitialName(uid: string, displayName: string) {
	return setDoc(
		userDoc(uid),
		{ displayName, photoUrl: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
		{ merge: true }
	);
}

export function updateLanguage(uid: string, language: Locale) {
	return updateDoc(userDoc(uid), { language, updatedAt: serverTimestamp() });
}

export function setActiveGroup(uid: string, activeGroupId: string) {
	return updateDoc(userDoc(uid), { activeGroupId, updatedAt: serverTimestamp() });
}

export function updateDisplayName(uid: string, displayName: string) {
	return updateDoc(userDoc(uid), { displayName, updatedAt: serverTimestamp() });
}

export function watchProfile(uid: string, onChange: (p: Profile | null) => void): Unsubscribe {
	return onSnapshot(userDoc(uid), (snap) => {
		const data = snap.data();
		onChange(
			data
				? {
						displayName: String(data.displayName ?? ''),
						photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : null,
						language: isLocale(data.language) ? data.language : null,
						activeGroupId: typeof data.activeGroupId === 'string' ? data.activeGroupId : null
					}
				: null
		);
	});
}
