import { describe, expect, it } from 'vitest';
import {
	countdown,
	defaultPakjesavond,
	fromLocalInput,
	isTheEvening,
	toLocalInput
} from './countdown';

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

describe('defaultPakjesavond', () => {
	it('returns this year before 5 December', () => {
		expect(defaultPakjesavond(new Date(2026, 10, 28))).toEqual(new Date(2026, 11, 5, 19, 0));
	});

	it('returns next year after 5 December', () => {
		expect(defaultPakjesavond(new Date(2026, 11, 6))).toEqual(new Date(2027, 11, 5, 19, 0));
	});
});

describe('isTheEvening', () => {
	const evening = new Date(2026, 11, 5, 19, 0);
	it('is true from the start until 12 hours later', () => {
		expect(isTheEvening(evening, new Date(2026, 11, 5, 18, 59))).toBe(false);
		expect(isTheEvening(evening, new Date(2026, 11, 5, 19, 0))).toBe(true);
		expect(isTheEvening(evening, new Date(2026, 11, 6, 6, 59))).toBe(true);
		expect(isTheEvening(evening, new Date(2026, 11, 6, 7, 0))).toBe(false);
	});
});

describe('datetime-local values', () => {
	it('round-trips local date and time', () => {
		const d = new Date(2026, 11, 5, 19, 30);
		expect(toLocalInput(d)).toBe('2026-12-05T19:30');
		expect(fromLocalInput('2026-12-05T19:30')).toEqual(d);
	});

	it('returns null for empty or invalid input', () => {
		expect(fromLocalInput('')).toBeNull();
		expect(fromLocalInput('5 december')).toBeNull();
	});
});
