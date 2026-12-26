import { classify, type SourceKind, ulid } from '@relay/shared';
import { json, text } from './http';

export const MAX_BODY_BYTES = 1_000_000;

// Added by Cloudflare or proxies on the way in, not sent by the sender.
const NOT_FROM_SENDER = /^(cf-|x-forwarded-|x-real-ip$|cdn-loop$)/;

function base64(bytes: Uint8Array): string {
	let s = '';
	for (const b of bytes) s += String.fromCharCode(b);
	return btoa(s);
}

function unavailable(err: unknown): Response {
	console.error('ingest: storage failed', err);
	return text(503, 'Could not store this event, so it was not accepted. Retry and it will be kept.', {
		'retry-after': '10',
	});
}

/**
 * Accepts one webhook. Returns 2xx only after the event and its fan-out rows are committed in a
 * single D1 batch (a transaction); any storage error returns 503 so the sender retries.
 */
export async function ingest(
	req: Request,
	db: D1Database,
	token: string,
	{ now = Date.now(), onFanOut }: { now?: number; onFanOut?: (destinationIds: string[]) => void } = {},
): Promise<Response> {
	if (req.method !== 'POST') return text(405, 'Send events to this URL with POST.', { allow: 'POST' });

	let source: { id: string; kind: SourceKind } | null;
	try {
		source = await db.prepare('SELECT id, kind FROM sources WHERE token = ?').bind(token).first();
	} catch (err) {
		return unavailable(err);
	}
	if (!source) return text(404, 'No source uses this URL. Copy the ingest URL from the Sources page.');

	const bytes = new Uint8Array(await req.arrayBuffer());
	if (bytes.byteLength > MAX_BODY_BYTES) {
		return text(413, `Event is ${bytes.byteLength} bytes; the limit is ${MAX_BODY_BYTES}.`);
	}
	let body: string;
	let encoding = 'utf8';
	try {
		body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		body = base64(bytes);
		encoding = 'base64';
	}

	const { eventType, dedupeKey, customer } = classify(source.kind, req.headers, encoding === 'utf8' ? body : '');
	const headers = [...req.headers].filter(([name]) => !NOT_FROM_SENDER.test(name));
	const id = ulid(now);

	// Fan-out is INSERT ... SELECT gated on the event row existing, so a duplicate creates nothing.
	const statements = [
		db
			.prepare(
				`INSERT INTO events (id, source_id, received_at, event_type, dedupe_key, customer, headers, body, body_encoding, body_bytes)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT (source_id, dedupe_key) DO NOTHING`,
			)
			.bind(
				id,
				source.id,
				now,
				eventType,
				dedupeKey,
				customer,
				JSON.stringify(headers),
				body,
				encoding,
				bytes.byteLength,
			),
		db
			.prepare(
				`INSERT INTO deliveries (id, event_id, destination_id, state, next_attempt_at, created_at)
				 SELECT 'dlv_' || lower(hex(randomblob(10))), e.id, s.destination_id, 'pending', ?2, ?2
				 FROM events e JOIN subscriptions s ON s.source_id = e.source_id
				 JOIN destinations d ON d.id = s.destination_id AND d.disabled_at IS NULL
				 WHERE e.id = ?1
				   AND (s.event_types IS NULL OR EXISTS (SELECT 1 FROM json_each(s.event_types) WHERE value = e.event_type))
				 RETURNING destination_id`,
			)
			.bind(id, now),
	];

	let inserted: number;
	try {
		const [event, fanOut] = await db.batch<{ destination_id: string }>(statements);
		inserted = event.meta.changes;
		if (fanOut.results.length) onFanOut?.(fanOut.results.map((r) => r.destination_id));
	} catch (err) {
		return unavailable(err);
	}

	if (inserted === 0) {
		const existing = await db
			.prepare('SELECT id FROM events WHERE source_id = ? AND dedupe_key = ?')
			.bind(source.id, dedupeKey)
			.first<{ id: string }>()
			.catch(() => null);
		return json(200, { id: existing?.id ?? null, duplicate: true });
	}
	return json(200, { id, duplicate: false });
}
