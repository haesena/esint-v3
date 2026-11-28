import { t } from './i18n/index.svelte';
/** User-facing message (current language) for a Firebase Auth error (or anything thrown during login). */
export function authErrorMessage(error: unknown): string {
	const code =
		typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';

	switch (code) {
		case 'auth/invalid-credential':
		case 'auth/wrong-password':
		case 'auth/user-not-found':
		case 'auth/invalid-login-credentials':
			return t('authError.wrongCredentials');
		case 'auth/invalid-email':
			return t('authError.invalidEmail');
		case 'auth/email-already-in-use':
			return t('authError.emailInUse');
		case 'auth/weak-password':
		case 'auth/password-does-not-meet-requirements':
			return t('authError.weakPassword');
		case 'auth/too-many-requests':
			return t('authError.tooManyRequests');
		case 'auth/network-request-failed':
			return t('authError.network');
		case 'auth/popup-blocked':
			return t('authError.popupBlocked');
		case 'auth/popup-closed-by-user':
		case 'auth/cancelled-popup-request':
			return t('authError.cancelled');
		case 'auth/account-exists-with-different-credential':
			return t('authError.otherProvider');
		case 'auth/unauthorized-domain':
			return t('authError.unauthorizedDomain');
		case 'auth/user-disabled':
			return t('authError.disabled');
		default:
			return t('authError.generic');
	}
}
