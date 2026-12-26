import { recordFailure, recordSuccess } from './circuit';
import { backoff, MAX_DELAY_MS, retryAfterMs } from './policy';
import { sign } from './sign';

export const LEASE_SLACK_MS = 15_000;
// Workers Free allows 50 outbound fetches per invocation; the rest run in the next alarm.
export const MAX_SENDS_PER_RUN = 40;
const RESPONSE_BODY_LIMIT = 4096;
// Hop-by-hop, or recomputed for the outbound request.
const NOT_FORWARDED =
	/^(host|content-length|connection|keep-alive|transfer-encoding|te|trailer|upgrade|proxy-.*|accept-encoding)$/;
export const INTERRUPTED =
	'No result recorded: the delivery worker stopped mid-attempt. Sent again with the same webhook-id.';

export interface DestinationRow {
	id: string;
	url: string;
	signing_secret: string;
	timeout_ms: number;
	max_concurrency: number;
	retry_window_ms: number;
	disabled_at: number | null;
	circuit: 'closed' | 'open' | 'half_open';
	next_probe_at: number | null;
}

interface Claimed {
	id: string;
	attempt_id: string;
	attempts: number;
	first_failed_at: number | null;
	event_id: string;
	headers: string;
	body: string;
	body_encoding: string;
	token: string;
}

export interface LaneDeps {
	fetch: typeof fetch;
	now: () => number;
	random: () => number;
}

interface Outcome {
	status: number | null;
	headers: string | null;
	body: string | null;
	error: string | null;
	retryAfter: string | null;
}

/**
 * Claims due deliveries in one transaction: expired leases go back to retrying (their open attempt
 * marked interrupted), then up to `limit` rows get a fresh claim token and an attempt row, so a crash
 * always leaves "started, no result". A probe takes the oldest waiting delivery whatever its schedule.
 */
async function claim(
	db: D1Database,
	dest: DestinationRow,
	now: number,
	limit: number,
	probe = false,
): Promise<Claimed[]> {
	const token = crypto.randomUUID();
	const lease = now + dest.timeout_ms + LEASE_SLACK_MS;
	const expired = `SELECT id FROM deliveries WHERE destination_id = ? AND state = 'delivering' AND lease_until < ?`;
	const results = await db.batch([
		db
			.prepare(
				`UPDATE attempts SET error = ? WHERE finished_at IS NULL AND error IS NULL AND delivery_id IN (${expired})`,
			)
			.bind(INTERRUPTED, dest.id, now),
		db
			.prepare(
				`UPDATE deliveries SET state = 'retrying', next_attempt_at = ?, lease_until = NULL, claim = NULL, last_error = ?
				 WHERE id IN (${expired})`,
			)
			.bind(now, INTERRUPTED, dest.id, now),
		db
			.prepare(
				`UPDATE deliveries SET state = 'delivering', lease_until = ?, claim = ?, attempts = attempts + 1
				 WHERE id IN (SELECT id FROM deliveries WHERE destination_id = ? AND state IN ('pending', 'retrying')
				   AND (? OR next_attempt_at <= ?) ORDER BY next_attempt_at, created_at, id LIMIT ?)`,
			)
			.bind(lease, token, dest.id, probe ? 1 : 0, now, limit),
		db
			.prepare(
				`INSERT INTO attempts (id, delivery_id, n, trigger, started_at)
				 SELECT 'att_' || substr(id, 5) || '_' || attempts, id, attempts,
				   CASE WHEN ? AND next_trigger = 'auto' THEN 'probe' ELSE next_trigger END, ?
				 FROM deliveries WHERE claim = ?`,
			)
			.bind(probe ? 1 : 0, now, token),
		db
			.prepare(
				`SELECT d.id, 'att_' || substr(d.id, 5) || '_' || d.attempts AS attempt_id, d.attempts, d.first_failed_at,
				   e.id AS event_id, e.headers, e.body, e.body_encoding
				 FROM deliveries d JOIN events e ON e.id = d.event_id WHERE d.claim = ?`,
			)
			.bind(token),
	]);
	return (results[4].results as Omit<Claimed, 'token'>[]).map((r) => ({ ...r, token }));
}

async function readCapped(res: Response, limit: number): Promise<string> {
	if (!res.body) return '';
	const reader = res.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	while (size < limit) {
		const { done, value } = await reader.read();
		if (done) break;
		chunks.push(value);
		size += value.byteLength;
	}
	await reader.cancel().catch(() => {});
	const all = new Uint8Array(size);
	let at = 0;
	for (const c of chunks) {
		all.set(c, at);
		at += c.byteLength;
	}
	return new TextDecoder().decode(all.subarray(0, limit));
}

function describeStatus(res: Response): string | null {
	if (res.ok) return null;
	if (res.status >= 300 && res.status < 400)
		return `Redirected to ${res.headers.get('location') ?? 'another URL'}. Redirects are not followed; update the destination URL.`;
	return `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
}

function describeError(err: unknown, timeoutMs: number): string {
	if (err instanceof Error && err.name === 'TimeoutError') return `No response within ${timeoutMs / 1000}s.`;
	return `Could not connect: ${err instanceof Error ? err.message : String(err)}`;
}

async function post(dest: DestinationRow, d: Claimed, deps: LaneDeps): Promise<Outcome> {
	const payload =
		d.body_encoding === 'base64'
			? Uint8Array.from(atob(d.body), (c) => c.charCodeAt(0))
			: new TextEncoder().encode(d.body);
	const timestamp = Math.floor(deps.now() / 1000);
	const headers = new Headers();
	for (const [name, value] of JSON.parse(d.headers) as [string, string][]) {
		if (!NOT_FORWARDED.test(name)) headers.append(name, value);
	}
	// Decision (architecture): webhook-id is the event id, so it stays the same across retries and replays.
	headers.set('webhook-id', d.event_id);
	headers.set('webhook-timestamp', String(timestamp));
	headers.set('webhook-signature', await sign(dest.signing_secret, d.event_id, timestamp, payload));
	headers.set('x-relay-attempt', String(d.attempts));
	try {
		const res = await deps.fetch(dest.url, {
			method: 'POST',
			headers,
			body: payload,
			redirect: 'manual',
			signal: AbortSignal.timeout(dest.timeout_ms),
		});
		return {
			status: res.status,
			headers: JSON.stringify([...res.headers]),
			body: await readCapped(res, RESPONSE_BODY_LIMIT),
			error: describeStatus(res),
			retryAfter: res.headers.get('retry-after'),
		};
	} catch (err) {
		return { status: null, headers: null, body: null, error: describeError(err, dest.timeout_ms), retryAfter: null };
	}
}

export const GONE =
	'HTTP 410 Gone: the app says this endpoint was removed. Destination disabled until you re-enable it.';
const DISABLED = 'Not sent: the destination was disabled after the app answered HTTP 410 Gone.';

async function attempt(db: D1Database, dest: DestinationRow, d: Claimed, deps: LaneDeps) {
	const started = deps.now();
	const out = await post(dest, d, deps);
	const finished = deps.now();
	const ok = out.status !== null && out.status >= 200 && out.status < 300;
	// Decision (product): 410 is the receiver saying "stop", as in Standard Webhooks. Retrying it would be noise.
	const gone = out.status === 410;

	let state = 'delivered';
	let next: number | null = null;
	let firstFailed: number | null = null;
	let gaveUp: number | null = null;
	let error = out.error;
	if (gone) {
		state = 'needs_attention';
		firstFailed = d.first_failed_at ?? started;
		gaveUp = finished;
		error = GONE;
	} else if (!ok) {
		firstFailed = d.first_failed_at ?? started;
		let delay = backoff(d.attempts, deps.random);
		const asked = out.status === 429 || out.status === 503 ? retryAfterMs(out.retryAfter, finished) : null;
		if (asked !== null) delay = Math.min(Math.max(delay, asked), MAX_DELAY_MS);
		if (finished - firstFailed >= dest.retry_window_ms) {
			state = 'needs_attention';
			gaveUp = finished;
		} else {
			state = 'retrying';
			next = finished + delay;
		}
	}

	const statements = [
		db
			.prepare(
				`UPDATE attempts SET finished_at = ?, status = ?, latency_ms = ?, response_headers = ?, response_body = ?, error = ?
				 WHERE id = ?`,
			)
			.bind(finished, out.status, finished - started, out.headers, out.body, error, d.attempt_id),
		db
			.prepare(
				`UPDATE deliveries SET state = ?, next_attempt_at = ?, lease_until = NULL, claim = NULL, next_trigger = 'auto',
				   last_status = ?, last_error = ?, delivered_at = ?, first_failed_at = ?, gave_up_at = ?
				 WHERE id = ? AND claim = ?`,
			)
			.bind(state, next, out.status, error, ok ? finished : null, firstFailed, gaveUp, d.id, d.token),
	];
	if (ok) statements.push(...recordSuccess(db, dest.id, finished));
	if (gone) {
		statements.push(
			db.prepare('UPDATE destinations SET disabled_at = ? WHERE id = ?').bind(finished, dest.id),
			db
				.prepare(
					`UPDATE deliveries SET state = 'needs_attention', gave_up_at = ?, last_error = ?
					 WHERE destination_id = ? AND state IN ('pending', 'retrying')`,
				)
				.bind(finished, DISABLED, dest.id),
		);
	}
	await db.batch(statements);
	if (!ok && !gone) await recordFailure(db, dest, error, started, finished);
}

/** Earliest time this destination has work: a due retry, or a lease that will need reclaiming. */
async function nextWake(db: D1Database, destinationId: string): Promise<number | null> {
	return db
		.prepare(
			`SELECT MIN(t) AS t FROM (
			   SELECT MIN(next_attempt_at) AS t FROM deliveries WHERE destination_id = ?1 AND state IN ('pending', 'retrying')
			   UNION ALL SELECT MIN(lease_until) FROM deliveries WHERE destination_id = ?1 AND state = 'delivering')`,
		)
		.bind(destinationId)
		.first<number | null>('t');
}

const loadDestination = (db: D1Database, id: string) =>
	db
		.prepare(
			`SELECT id, url, signing_secret, timeout_ms, max_concurrency, retry_window_ms, disabled_at, circuit, next_probe_at
			 FROM destinations WHERE id = ?`,
		)
		.bind(id)
		.first<DestinationRow>();

/**
 * One run of a destination's lane: claim up to its concurrency cap, send in parallel, repeat until
 * nothing is due or the run's fetch budget is spent. While the circuit is open only a probe goes out,
 * when it is due. Returns when the lane should run next, or null.
 */
export async function runLane(db: D1Database, destinationId: string, deps: LaneDeps): Promise<number | null> {
	let dest = await loadDestination(db, destinationId);
	let sent = 0;
	while (dest && dest.disabled_at === null && sent < MAX_SENDS_PER_RUN) {
		const now = deps.now();
		const open = dest.circuit !== 'closed';
		if (open && (dest.next_probe_at ?? 0) > now) break;
		const limit = open ? 1 : Math.min(dest.max_concurrency, MAX_SENDS_PER_RUN - sent);
		const due = await claim(db, dest, now, limit, open);
		if (due.length === 0) break;
		const current = dest;
		await Promise.all(due.map((d) => attempt(db, current, d, deps)));
		sent += due.length;
		// The round may have opened or closed the circuit, or disabled the destination.
		dest = await loadDestination(db, destinationId);
	}
	if (!dest || dest.disabled_at !== null) return null;
	const next = await nextWake(db, destinationId);
	if (next === null) return null;
	return dest.circuit === 'closed' ? next : (dest.next_probe_at ?? next);
}
