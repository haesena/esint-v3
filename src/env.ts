import { defineEnvVars } from '@sveltejs/kit/env';

// Firebase web config. Not secret (it only identifies the project); inlined at build time.
// Values come from .env locally (see .env.example) and from CI variables in the deploy pipeline.
const firebaseVar = (description: string) => ({ public: true, static: true, description });

export const variables = defineEnvVars({
	PUBLIC_FIREBASE_API_KEY: firebaseVar('Firebase web API key'),
	PUBLIC_FIREBASE_AUTH_DOMAIN: firebaseVar('Firebase auth domain, e.g. <project>.firebaseapp.com'),
	PUBLIC_FIREBASE_PROJECT_ID: firebaseVar('Firebase project id'),
	PUBLIC_FIREBASE_MESSAGING_SENDER_ID: firebaseVar('Firebase Cloud Messaging sender id'),
	PUBLIC_FIREBASE_APP_ID: firebaseVar('Firebase web app id')
});
