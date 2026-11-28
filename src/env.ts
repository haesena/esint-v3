import { defineEnvVars } from '@sveltejs/kit/env';

// Firebase web config for project `esint-4cc67`. These values are not secret: they only identify
// the project and are visible in every browser that loads the app. Access is enforced by
// Firestore security rules and Cloud Functions. Committed as defaults so local builds and CI work
// without extra setup; override any of them via the environment (e.g. for a test project).
const firebaseVar = (description: string, fallback: string) => ({
	public: true,
	static: true,
	description,
	schema: (value: string | undefined) => value || fallback
});

export const variables = defineEnvVars({
	PUBLIC_FIREBASE_API_KEY: firebaseVar(
		'Firebase web API key',
		'AIzaSyCSj4ev9pQM5O5OTuwQpVvYBl4VwX_Ty64'
	),
	PUBLIC_FIREBASE_AUTH_DOMAIN: firebaseVar('Firebase auth domain', 'esint-4cc67.firebaseapp.com'),
	PUBLIC_FIREBASE_PROJECT_ID: firebaseVar('Firebase project id', 'esint-4cc67'),
	PUBLIC_FIREBASE_STORAGE_BUCKET: firebaseVar(
		'Firebase Storage bucket',
		'esint-4cc67.firebasestorage.app'
	),
	PUBLIC_FIREBASE_MESSAGING_SENDER_ID: firebaseVar(
		'Firebase Cloud Messaging sender id',
		'756327887291'
	),
	PUBLIC_USE_EMULATORS: {
		public: true,
		static: true,
		description: 'Set to "true" to use the local Auth/Firestore emulators (npm run dev:emulators)',
		schema: (value: string | undefined) => value === 'true'
	},
	// Public half of the Web Push key pair (Firebase console → Cloud Messaging → Web Push
	// certificates). Not secret: the browser needs it to subscribe. Empty = no notifications.
	PUBLIC_FIREBASE_VAPID_KEY: firebaseVar(
		'Firebase Cloud Messaging Web Push (VAPID) public key',
		'BJAkRCTLAPRJH7wVHpRbKD429Wdd0836YO45htO-8KFEUvnrRNIy7Y8R7rnsQZ8HA0tmMcnPdey-nIg9QnTkR8A'
	),
	PUBLIC_FIREBASE_APP_ID: firebaseVar(
		'Firebase web app id',
		'1:756327887291:web:6090008660953c8bf8149e'
	)
});
