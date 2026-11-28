import { onAuthStateChanged, signOut as firebaseSignOut, type User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import { auth } from './firebase';
import { ensureProfile, watchProfile, type Profile } from './profile';

/** App-wide login state. `ready` turns true once Firebase knows whether someone is logged in. */
class Session {
	ready = $state(false);
	user = $state<User | null>(null);
	profile = $state<Profile | null>(null);
	/** Set when creating/reading the profile failed (e.g. offline on first login). */
	profileError = $state<string | null>(null);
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
	session.ready = true;

	if (user) {
		ensureProfile(user)
			.then(() => {
				if (session.user?.uid !== user.uid) return;
				stopProfile = watchProfile(user.uid, (p) => (session.profile = p));
			})
			.catch((err: unknown) => {
				console.error('Could not load profile', err);
				session.profileError = 'Je profiel kon niet geladen worden. Probeer later opnieuw.';
			});
	}
});
