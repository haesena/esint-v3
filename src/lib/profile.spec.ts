import { describe, expect, it, vi } from 'vitest';

// profile.ts imports the Firebase app; only the pure helper is tested here.
vi.mock('./firebase', () => ({ db: {} }));

const { fallbackName, MAX_NAME_LENGTH } = await import('./profile');

describe('fallbackName', () => {
	it('prefers the provider display name', () => {
		expect(fallbackName({ displayName: ' Anna ', email: 'anna@example.com' })).toBe('Anna');
	});

	it('falls back to the part before @ of the e-mail', () => {
		expect(fallbackName({ displayName: null, email: 'tom.jansen@example.com' })).toBe('tom.jansen');
	});

	it('never returns an empty or overlong name', () => {
		expect(fallbackName({ displayName: '', email: null })).toBe('Sint');
		expect(fallbackName({ displayName: 'x'.repeat(80), email: null })).toHaveLength(
			MAX_NAME_LENGTH
		);
	});
});
