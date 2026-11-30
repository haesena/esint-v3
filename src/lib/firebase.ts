import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import {
	connectFirestoreEmulator,
	initializeFirestore,
	memoryLocalCache,
	persistentLocalCache
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import {
	PUBLIC_FIREBASE_API_KEY,
	PUBLIC_FIREBASE_APP_ID,
	PUBLIC_FIREBASE_AUTH_DOMAIN,
	PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
	PUBLIC_FIREBASE_PROJECT_ID,
	PUBLIC_FIREBASE_STORAGE_BUCKET,
	PUBLIC_USE_EMULATORS
} from '$app/env/public';

// Web config is not secret; it identifies the project. Access is enforced by
// Firestore security rules and Cloud Functions.
export const app = initializeApp({
	apiKey: PUBLIC_FIREBASE_API_KEY,
	authDomain: PUBLIC_FIREBASE_AUTH_DOMAIN,
	projectId: PUBLIC_FIREBASE_PROJECT_ID,
	storageBucket: PUBLIC_FIREBASE_STORAGE_BUCKET,
	messagingSenderId: PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
	appId: PUBLIC_FIREBASE_APP_ID
});

export const auth = getAuth(app);
// Offline cache so lists still open with a bad connection (in-memory for local emulator runs).
export const db = initializeFirestore(app, {
	localCache: PUBLIC_USE_EMULATORS ? memoryLocalCache() : persistentLocalCache()
});
export const functions = getFunctions(app, 'europe-west1');
/** Scans of archived poems. */
export const storage = getStorage(app);

if (PUBLIC_USE_EMULATORS) {
	connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
	connectFirestoreEmulator(db, '127.0.0.1', 8080);
	connectFunctionsEmulator(functions, '127.0.0.1', 5001);
	connectStorageEmulator(storage, '127.0.0.1', 9199);
}
