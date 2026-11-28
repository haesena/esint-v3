import { i18n, setLocale, t } from './i18n/index.svelte';
import { onAuthStateChanged, signOut as firebaseSignOut, type User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import { auth } from './firebase';
import { ensureProfile, savePrivateEmail, watchProfile, type Profile } from './profile';

/** App-wide login state. `ready` turns true once Firebase knows whether someone is logged in. */
class Session {
	ready = $state(false);
	user = $state<User | null>(null);
	profile = $state<Profile | null>(null);
	/** Set when creating/reading the profile failed (e.g. offline on first login). */
	profileError = $state<string | null>(null);
	/** Superadmin custom claim (set by scripts/set-superadmin.ts). */
	isSuper = $state(false);
	/** True right after the user tapped "Afmelden": go to plain /login, without ?redirect=. */
	signedOutOnPurpose = false;

	get name(): string {
		return this.profile?.displayName || this.user?.displayName || '';
	}
}

export const session = new Session();

export async function signOut(): Promise<void> {
	session.signedOutOnPurpose = true;
	await firebaseSignOut(auth);
}

let stopProfile: Unsubscribe | null = null;

onAuthStateChanged(auth, (user) => {
	stopProfile?.();
	stopProfile = null;
	session.user = user;
	session.profile = null;
	session.profileError = null;
	session.isSuper = false;
	session.ready = true;

	if (user) {
		// Force a fresh token so a newly granted superadmin role shows up after re-login.
		user
			.getIdTokenResult(true)
			.then((t) => {
				if (session.user?.uid === user.uid) session.isSuper = t.claims.superadmin === true;
			})
			.catch((err: unknown) => console.error('Could not read token claims', err));
		savePrivateEmail(user).catch((err: unknown) => console.error('Could not save e-mail', err));

		ensureProfile(user)
			.then(() => {
				if (session.user?.uid !== user.uid) return;
				stopProfile = watchProfile(user.uid, (p) => {
					session.profile = p;
					// A language chosen on another device follows the account.
					if (p?.language && p.language !== i18n.locale) setLocale(p.language);
				});
			})
			.catch((err: unknown) => {
				console.error('Could not load profile', err);
				session.profileError = t('profile.loadFailed');
			});
	}
});

/** The logged-in user as needed to create a member (name and photo from the profile). */
export function me(): { uid: string; displayName: string; photoUrl: string | null } | null {
	if (!session.user) return null;
	return {
		uid: session.user.uid,
		displayName: (session.name || 'Sint').slice(0, 50),
		photoUrl: session.profile?.photoUrl ?? session.user.photoURL ?? null
	};
}
