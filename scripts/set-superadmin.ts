/**
 * Give (or take away) the superadmin role: a custom claim on the Firebase Auth account.
 * Only an admin credential can set it, so nobody can make themselves superadmin from the app.
 *
 *   node scripts/set-superadmin.ts someone@example.com           grant
 *   node scripts/set-superadmin.ts someone@example.com --remove  revoke
 *
 * Credentials: Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS), or the
 * Auth emulator when FIREBASE_AUTH_EMULATOR_HOST is set.
 */
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const email = process.argv[2]?.trim();
const remove = process.argv.includes('--remove');
if (!email || !email.includes('@')) {
	console.error('Usage: node scripts/set-superadmin.ts <email> [--remove]');
	process.exit(1);
}

const auth = getAuth(initializeApp({ projectId: process.env.FIREBASE_PROJECT ?? 'esint-4cc67' }));

try {
	const user = await auth.getUserByEmail(email);
	const claims = { ...(user.customClaims ?? {}) };
	if (remove) delete claims.superadmin;
	else claims.superadmin = true;
	await auth.setCustomUserClaims(user.uid, claims);
	console.log(
		`${remove ? 'Removed' : 'Granted'} superadmin for account ${user.uid}. ` +
			'Log out and in again in the app for it to take effect.'
	);
} catch (err) {
	const code = (err as { code?: string }).code;
	if (code === 'auth/user-not-found') {
		console.error('No account with that e-mail address. Log in to the app once first.');
	} else {
		console.error(err);
	}
	process.exit(1);
}
