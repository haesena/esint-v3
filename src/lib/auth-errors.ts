/** Dutch, user-facing message for a Firebase Auth error (or anything thrown during login). */
export function authErrorMessage(error: unknown): string {
	const code =
		typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';

	switch (code) {
		case 'auth/invalid-credential':
		case 'auth/wrong-password':
		case 'auth/user-not-found':
		case 'auth/invalid-login-credentials':
			return 'E-mailadres of wachtwoord klopt niet.';
		case 'auth/invalid-email':
			return 'Dat is geen geldig e-mailadres.';
		case 'auth/email-already-in-use':
			return 'Er bestaat al een account met dit e-mailadres. Log in of vraag een nieuw wachtwoord aan.';
		case 'auth/weak-password':
		case 'auth/password-does-not-meet-requirements':
			return 'Kies een sterker wachtwoord (minstens 6 tekens).';
		case 'auth/too-many-requests':
			return 'Te veel pogingen. Wacht even en probeer het opnieuw.';
		case 'auth/network-request-failed':
			return 'Geen verbinding. Controleer je internet en probeer opnieuw.';
		case 'auth/popup-blocked':
			return 'Het aanmeldvenster werd geblokkeerd. Sta pop-ups toe en probeer opnieuw.';
		case 'auth/popup-closed-by-user':
		case 'auth/cancelled-popup-request':
			return 'Aanmelden geannuleerd.';
		case 'auth/account-exists-with-different-credential':
			return 'Dit e-mailadres is al gekoppeld aan een andere manier van aanmelden. Probeer met Google of met je wachtwoord.';
		case 'auth/unauthorized-domain':
			return 'Aanmelden is niet toegestaan op dit adres (domein niet geautoriseerd in Firebase).';
		case 'auth/user-disabled':
			return 'Dit account is uitgeschakeld.';
		default:
			return 'Er ging iets mis. Probeer het opnieuw.';
	}
}
