import { describe, expect, it } from 'vitest';
import { defaultCelebration, seasonYear } from './events.js';

describe('events', () => {
	it('puts pakjesavond on 5 December, 19:00 Brussels time', () => {
		expect(defaultCelebration(2026).toISOString()).toBe('2026-12-05T18:00:00.000Z');
	});

	it('switches to next season the day after pakjesavond', () => {
		expect(seasonYear(new Date('2026-11-28T12:00:00Z'))).toBe(2026);
		expect(seasonYear(new Date('2026-12-06T20:00:00Z'))).toBe(2026);
		expect(seasonYear(new Date('2026-12-07T09:00:00Z'))).toBe(2027);
		expect(seasonYear(new Date('2027-01-15T09:00:00Z'))).toBe(2027);
	});
});
