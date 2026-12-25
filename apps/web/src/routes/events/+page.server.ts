import { db, type EventRow, read, relayUrl, type SourceRow } from '#lib/server/db.js';
import type { PageServerLoad } from './$types';

const PAGE = 50;

export const load: PageServerLoad = async ({ url, locals }) => {
	const d1 = db();
	const before = url.searchParams.get('before');
	const dayAgo = Date.now() - 86_400_000;

	const [events, today, sources] = await read('events', () =>
		Promise.all([
			d1
				.prepare(
					`SELECT e.id, e.received_at, e.event_type, e.body_bytes, s.name AS source_name, s.kind AS source_kind,
					   COUNT(d.id) AS total, COALESCE(SUM(d.state = 'delivered'), 0) AS delivered,
					   COALESCE(SUM(d.state = 'retrying'), 0) AS retrying, COALESCE(SUM(d.state = 'needs_attention'), 0) AS needs,
					   COALESCE(SUM(d.state IN ('pending', 'retrying') AND dst.circuit = 'open'), 0) AS held
					 FROM events e JOIN sources s ON s.id = e.source_id
					 LEFT JOIN deliveries d ON d.event_id = e.id
					 LEFT JOIN destinations dst ON dst.id = d.destination_id
					 WHERE (?1 IS NULL OR e.id < ?1)
					 GROUP BY e.id ORDER BY e.id DESC LIMIT ?2`,
				)
				.bind(before, PAGE + 1)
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
		today: today ?? 0,
		sources: sources.results,
		relayUrl: relayUrl(),
		now: Date.now(),
		tz: locals.tz,
	};
};
