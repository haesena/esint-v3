import { describe, expect, it } from 'vitest';
import { countdown, nextPakjesavond } from './countdown';

describe('countdown', () => {
	it('splits the remaining time into days, hours and minutes', () => {
		const now = new Date(2026, 10, 28, 12, 0);
		expect(countdown(new Date(2026, 11, 5, 19, 30), now)).toEqual({
			days: 7,
			hours: 7,
			minutes: 30,
			passed: false
		});
	});

	it('reports passed for a date in the past', () => {
		expect(countdown(new Date(2020, 0, 1), new Date(2026, 0, 1)).passed).toBe(true);
	});
});

describe('nextPakjesavond', () => {
	it('returns this year before 5 December', () => {
		expect(nextPakjesavond(new Date(2026, 10, 28))).toEqual(new Date(2026, 11, 5, 19, 0));
	});

	it('returns next year after 5 December', () => {
		expect(nextPakjesavond(new Date(2026, 11, 6))).toEqual(new Date(2027, 11, 5, 19, 0));
	});
});
