const UNITS: [string, number][] = [
	['d', 86_400_000],
	['h', 3_600_000],
	['m', 60_000],
	['s', 1000],
];

/** "4s ago", "12m ago", "3h ago". Timezone-free so server and client render the same text. */
export function ago(ms: number, now = Date.now()): string {
	const diff = Math.max(0, now - ms);
	if (diff < 1000) return 'just now';
	for (const [unit, size] of UNITS) if (diff >= size) return `${Math.floor(diff / size)}${unit} ago`;
	return 'just now';
}

export function bytes(n: number): string {
	if (n < 1024) return `${n} B`;
	if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
	return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export const count = (n: number) => new Intl.NumberFormat('en').format(n);

/**
 * Clock time in the viewer's zone: "14:02:31" today, "24 Dec 14:02" before that. Decision (product):
 * replaces v1's "3m ago", which repeated on every row of a burst and hid the order of events.
 */
export function clock(ms: number, tz: string, now = Date.now()): string {
	const day = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, dateStyle: 'short' }).format(t);
	const sameDay = day(ms) === day(now);
	return new Intl.DateTimeFormat('en-GB', {
		timeZone: tz,
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		...(sameDay ? { second: '2-digit' } : { day: 'numeric', month: 'short' }),
	}).format(ms);
}

/** Time of day with seconds, for rows that already sit under a day heading. */
export function timeOfDay(ms: number, tz: string): string {
	return new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeStyle: 'medium' }).format(ms);
}

/** "Today", "Yesterday", "24 Dec", or "24 Dec 2025" outside the current year: a list's day heading. */
export function dayLabel(ms: number, tz: string, now = Date.now()): string {
	const key = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, dateStyle: 'short' }).format(t);
	if (key(ms) === key(now)) return 'Today';
	if (key(ms) === key(now - 86_400_000)) return 'Yesterday';
	const year = (t: number) => new Intl.DateTimeFormat('en', { timeZone: tz, year: 'numeric' }).format(t);
	return new Intl.DateTimeFormat('en-GB', {
		timeZone: tz,
		day: 'numeric',
		month: 'short',
		...(year(ms) === year(now) ? {} : { year: 'numeric' }),
	}).format(ms);
}

/** "45 s", "20 min", "2 h 5 min": how long an outage lasted. */
export function duration(ms: number): string {
	const s = Math.max(0, Math.round(ms / 1000));
	if (s < 60) return `${s} s`;
	const m = Math.round(s / 60);
	if (m < 60) return `${m} min`;
	const h = Math.floor(m / 60);
	return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
