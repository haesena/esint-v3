import { describe, expect, it, vi } from 'vitest';

vi.mock('./firebase', () => ({ db: {} }));
const { normalizeUrl } = await import('./wishes');

describe('normalizeUrl', () => {
	it('adds https:// to links typed without a scheme', () => {
		expect(normalizeUrl('bol.com/p/lego')).toBe('https://bol.com/p/lego');
		expect(normalizeUrl('  www.boek.be ')).toBe('https://www.boek.be/');
	});

	it('keeps http(s) links', () => {
		expect(normalizeUrl('http://shop.be/a?b=1')).toBe('http://shop.be/a?b=1');
		expect(normalizeUrl('https://lego.com')).toBe('https://lego.com/');
	});

	it('rejects empty input and non-web links', () => {
		expect(normalizeUrl('')).toBeNull();
		expect(normalizeUrl('javascript:alert(1)')).toBeNull();
		expect(normalizeUrl('mailto:a@b.be')).toBeNull();
		expect(normalizeUrl('gewoon tekst')).toBeNull();
	});
});
