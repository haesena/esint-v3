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

/** Next pakjesavond (5 December, 19:00 local time) on or after `now`. */
export function nextPakjesavond(now: Date = new Date()): Date {
	const thisYear = new Date(now.getFullYear(), 11, 5, 19, 0, 0);
	return now <= thisYear ? thisYear : new Date(now.getFullYear() + 1, 11, 5, 19, 0, 0);
}
