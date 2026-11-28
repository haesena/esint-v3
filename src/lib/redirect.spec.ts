import { describe, expect, it } from 'vitest';
import { isPublicPath, safeRedirect } from './redirect';

describe('safeRedirect', () => {
	it('keeps same-site paths', () => {
		expect(safeRedirect('/profile')).toBe('/profile');
		expect(safeRedirect('/invite/abc?x=1')).toBe('/invite/abc?x=1');
	});

	it('rejects external or malformed targets', () => {
		expect(safeRedirect('https://evil.example')).toBe('/');
		expect(safeRedirect('//evil.example')).toBe('/');
		expect(safeRedirect('/\\evil.example')).toBe('/');
		expect(safeRedirect('')).toBe('/');
		expect(safeRedirect(null)).toBe('/');
	});
});

describe('isPublicPath', () => {
	it('recognises the login pages', () => {
		expect(isPublicPath('/login')).toBe(true);
		expect(isPublicPath('/signup')).toBe(true);
		expect(isPublicPath('/reset-password')).toBe(true);
	});

	it('treats everything else as private', () => {
		expect(isPublicPath('/')).toBe(false);
		expect(isPublicPath('/profile')).toBe(false);
		expect(isPublicPath('/loginx')).toBe(false);
	});
});
