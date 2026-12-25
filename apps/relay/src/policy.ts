export const BASE_DELAY_MS = 10_000;
export const MAX_DELAY_MS = 3_600_000;

/**
 * Delay after failed attempt n (1-based), ceiling min(10s * 2^(n-1), 1h).
 * Decision (code): equal jitter (half fixed, half random), not the planned full jitter, which can draw ~0
 * and hammer an app that is already down.
 */
export function backoff(n: number, random = Math.random): number {
	const ceiling = Math.min(BASE_DELAY_MS * 2 ** Math.max(0, n - 1), MAX_DELAY_MS);
	return Math.round(ceiling / 2 + (ceiling / 2) * random());
}

/** Seconds or HTTP date from a 429/503 Retry-After header, in ms; null when absent or unreadable. */
export function retryAfterMs(header: string | null, now: number): number | null {
	if (!header) return null;
	const secs = Number(header);
	if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
	const at = Date.parse(header);
	return Number.isNaN(at) ? null : Math.max(0, at - now);
}
