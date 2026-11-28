import { describe, expect, it } from 'vitest';
import { isFreshWish } from './notifications.js';

const ts = (d: Date) => ({ toMillis: () => d.getTime() });

describe('isFreshWish', () => {
	const now = new Date('2026-11-28T20:00:00Z');
	it('is true for a wish created just now', () => {
		expect(isFreshWish(ts(new Date('2026-11-28T19:59:30Z')), now)).toBe(true);
	});
	it('is false for old (migrated or moved) wishes and without a timestamp', () => {
		expect(isFreshWish(ts(new Date('2017-11-01T10:00:00Z')), now)).toBe(false);
		expect(isFreshWish(undefined, now)).toBe(false);
		expect(isFreshWish('2026-11-28T20:00:00Z', now)).toBe(false);
	});
});
