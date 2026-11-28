import {
	createUserWithEmailAndPassword,
	GoogleAuthProvider,
	sendPasswordResetEmail,
	signInWithEmailAndPassword,
	signInWithPopup,
	updateProfile
} from 'firebase/auth';
import { auth } from './firebase';
import { setInitialName } from './profile';

auth.languageCode = 'nl';

// Popup instead of redirect: the app runs on *.web.app while the auth handler lives on
// *.firebaseapp.com, and redirect sign-in breaks across domains in browsers that partition storage.
export async function signInWithGoogle(): Promise<void> {
	const provider = new GoogleAuthProvider();
	provider.setCustomParameters({ prompt: 'select_account' });
	await signInWithPopup(auth, provider);
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
	await signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signUpWithEmail(
	name: string,
	email: string,
	password: string
): Promise<void> {
	const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
	await updateProfile(user, { displayName: name });
	await setInitialName(user.uid, name);
}

export async function resetPassword(email: string): Promise<void> {
	await sendPasswordResetEmail(auth, email.trim());
}
