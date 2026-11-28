export interface Countdown {
	days: number;
	hours: number;
	minutes: number;
	passed: boolean;
}

/** Time remaining until `target`, measured from `now`. */
export function countdown(target: Date, now: Date = new Date()): Countdown {
	const ms = target.getTime() - now.getTime();
	if (ms <= 0) return { days: 0, hours: 0, minutes: 0, passed: true };
	const minutesTotal = Math.floor(ms / 60_000);
	return {
		days: Math.floor(minutesTotal / (60 * 24)),
		hours: Math.floor(minutesTotal / 60) % 24,
		minutes: minutesTotal % 60,
		passed: false
	};
}

/** It's the evening itself: from the start until 12 hours later. */
export function isTheEvening(target: Date, now: Date = new Date()): boolean {
	const ms = now.getTime() - target.getTime();
	return ms >= 0 && ms < 12 * 3_600_000;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Value for <input type="datetime-local"> in local time, e.g. "2026-12-05T19:00". */
export function toLocalInput(d: Date): string {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Parse a datetime-local value (local time); null when empty or invalid. */
export function fromLocalInput(value: string): Date | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
	if (!m) return null;
	const [y, mo, d, h, mi] = m.slice(1).map(Number);
	const date = new Date(y, mo - 1, d, h, mi);
	return Number.isNaN(date.getTime()) ? null : date;
}

/** Suggestion when no date is set yet: 5 December, 19:00 local time, this year or next. */
export function defaultPakjesavond(now: Date = new Date()): Date {
	const thisYear = new Date(now.getFullYear(), 11, 5, 19, 0, 0);
	return now <= thisYear ? thisYear : new Date(now.getFullYear() + 1, 11, 5, 19, 0, 0);
}
