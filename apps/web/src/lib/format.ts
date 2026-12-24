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
