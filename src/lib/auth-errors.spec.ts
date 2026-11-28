import { describe, expect, it } from 'vitest';
import { authErrorMessage } from './auth-errors';

describe('authErrorMessage', () => {
	it('maps wrong credentials to one generic message', () => {
		const msg = 'E-mailadres of wachtwoord klopt niet.';
		expect(authErrorMessage({ code: 'auth/invalid-credential' })).toBe(msg);
		expect(authErrorMessage({ code: 'auth/wrong-password' })).toBe(msg);
		expect(authErrorMessage({ code: 'auth/user-not-found' })).toBe(msg);
	});

	it('explains an existing account on signup', () => {
		expect(authErrorMessage({ code: 'auth/email-already-in-use' })).toMatch(/bestaat al/);
	});

	it('falls back to a generic message for unknown errors', () => {
		expect(authErrorMessage(new Error('boom'))).toBe('Er ging iets mis. Probeer het opnieuw.');
		expect(authErrorMessage(null)).toBe('Er ging iets mis. Probeer het opnieuw.');
	});
});
