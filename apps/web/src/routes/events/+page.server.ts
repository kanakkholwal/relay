import { db, type EventRow, read, relayUrl, type SourceRow } from '#lib/server/db.js';
import type { PageServerLoad } from './$types';

const PAGE = 50;
const STATUSES = ['needs', 'held', 'retrying', 'delivered'];

// Decision (product): search covers the payload too, so an order number or email from a support
// ticket finds its event. A LIKE scan is fine at this size; FTS5 is the move at 100x.
const HAVING: Record<string, string> = {
	needs: 'needs > 0',
	held: 'held > 0',
	retrying: 'retrying > held',
	delivered: 'total > 0 AND delivered = total',
};

export const load: PageServerLoad = async ({ url, locals }) => {
	const d1 = db();
	const before = url.searchParams.get('before');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
	const status = STATUSES.includes(url.searchParams.get('status') ?? '') ? url.searchParams.get('status') : null;
	const like = q ? `%${q.replace(/[!%_]/g, '!$&')}%` : null;
	const dayAgo = Date.now() - 86_400_000;

	const [events, today, sources] = await read('events', () =>
		Promise.all([
			d1
				.prepare(
					`SELECT e.id, e.received_at, e.event_type, e.customer, e.body_bytes, s.name AS source_name, s.kind AS source_kind,
					   COUNT(d.id) AS total, COALESCE(SUM(d.state = 'delivered'), 0) AS delivered,
					   COALESCE(SUM(d.state = 'retrying'), 0) AS retrying, COALESCE(SUM(d.state = 'needs_attention'), 0) AS needs,
					   COALESCE(SUM(d.state IN ('pending', 'retrying') AND dst.circuit = 'open'), 0) AS held
					 FROM events e JOIN sources s ON s.id = e.source_id
					 LEFT JOIN deliveries d ON d.event_id = e.id
					 LEFT JOIN destinations dst ON dst.id = d.destination_id
					 WHERE (?1 IS NULL OR e.id < ?1)
					   AND (?3 IS NULL OR e.id = ?4 OR e.dedupe_key = ?4 OR e.event_type LIKE ?3 ESCAPE '!'
					     OR e.customer LIKE ?3 ESCAPE '!' OR e.body LIKE ?3 ESCAPE '!')
					 GROUP BY e.id ${status ? `HAVING ${HAVING[status]}` : ''} ORDER BY e.id DESC LIMIT ?2`,
				)
				.bind(before, PAGE + 1, like, q)
				.all<EventRow>(),
			d1.prepare('SELECT COUNT(*) AS n FROM events WHERE received_at > ?').bind(dayAgo).first<number>('n'),
			d1.prepare('SELECT id, name, kind, token FROM sources ORDER BY created_at').all<SourceRow>(),
		]),
	);

	const rows = events.results;
	return {
		events: rows.slice(0, PAGE),
		older: rows.length > PAGE ? rows[PAGE - 1].id : null,
		paged: before !== null,
		q,
		status,
		today: today ?? 0,
		sources: sources.results,
		relayUrl: relayUrl(),
		now: Date.now(),
		tz: locals.tz,
	};
};
