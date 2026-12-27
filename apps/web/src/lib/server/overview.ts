export interface IncidentRow {
	id: string;
	destination_id: string;
	destination_name: string;
	started_at: number;
	ended_at: number | null;
	cause: string | null;
	next_probe_at: number | null;
	affected: number;
	delivered: number;
	needs: number;
	waiting: number;
	customers: number;
	waiting_customers: number;
	replayed: number;
	last_delivered_at: number | null;
}

export interface NeedsGroup {
	destination_id: string;
	destination_name: string;
	disabled_at: number | null;
	count: number;
	customers: number;
	oldest: number;
	last_error: string | null;
}

export interface Alerts {
	open: { destination_name: string; since: number; held: number }[];
	disabled: string[];
	needs: number;
}

/**
 * Decision (product): an incident's impact is every delivery to that app still outstanding at some
 * point while it was down, so it matches the "holding N" band, including events queued just before.
 */
export function incidents(db: D1Database, since: number, now: number) {
	return db
		.prepare(
			`SELECT i.id, i.destination_id, dst.name AS destination_name, i.started_at, i.ended_at, i.cause, dst.next_probe_at,
			   COUNT(d.id) AS affected, COALESCE(SUM(d.state = 'delivered'), 0) AS delivered,
			   COALESCE(SUM(d.state = 'needs_attention'), 0) AS needs,
			   COALESCE(SUM(d.state IN ('pending', 'retrying', 'delivering')), 0) AS waiting,
			   COUNT(DISTINCT e.customer) AS customers, MAX(d.delivered_at) AS last_delivered_at,
			   COUNT(DISTINCT CASE WHEN d.state IN ('pending', 'retrying', 'delivering') THEN e.customer END) AS waiting_customers,
			   COUNT(DISTINCT CASE WHEN EXISTS (SELECT 1 FROM attempts a WHERE a.delivery_id = d.id
			     AND a.trigger IN ('replay', 'bulk_replay') AND a.started_at >= i.started_at) THEN d.id END) AS replayed
			 FROM incidents i JOIN destinations dst ON dst.id = i.destination_id
			 LEFT JOIN deliveries d ON d.destination_id = i.destination_id
			   AND d.created_at <= COALESCE(i.ended_at, ?1)
			   AND COALESCE(d.delivered_at, d.gave_up_at, ?1) >= i.started_at
			 LEFT JOIN events e ON e.id = d.event_id
			 WHERE i.ended_at IS NULL OR i.started_at > ?2
			 GROUP BY i.id ORDER BY i.ended_at IS NULL DESC, i.started_at DESC LIMIT 8`,
		)
		.bind(now, since)
		.all<IncidentRow>();
}

export function needsGroups(db: D1Database) {
	return db
		.prepare(
			`SELECT d.destination_id, dst.name AS destination_name, dst.disabled_at, COUNT(*) AS count,
			   COUNT(DISTINCT e.customer) AS customers, MIN(e.received_at) AS oldest,
			   (SELECT x.last_error FROM deliveries x WHERE x.destination_id = d.destination_id AND x.state = 'needs_attention'
			    ORDER BY x.gave_up_at DESC LIMIT 1) AS last_error
			 FROM deliveries d JOIN destinations dst ON dst.id = d.destination_id JOIN events e ON e.id = d.event_id
			 WHERE d.state = 'needs_attention' GROUP BY d.destination_id ORDER BY count DESC`,
		)
		.all<NeedsGroup>();
}

/** The band shown on every page: what is down right now and how much needs Riya. */
export async function alerts(db: D1Database): Promise<Alerts> {
	const [open, disabled, needs] = await db.batch([
		db.prepare(
			`SELECT dst.name AS destination_name, COALESCE(dst.failing_since, dst.circuit_opened_at) AS since,
			   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = dst.id AND x.state IN ('pending', 'retrying')) AS held
			 FROM destinations dst WHERE dst.circuit = 'open' AND dst.disabled_at IS NULL AND dst.removed_at IS NULL ORDER BY since`,
		),
		db.prepare(
			'SELECT name FROM destinations WHERE disabled_at IS NOT NULL AND removed_at IS NULL ORDER BY disabled_at',
		),
		db.prepare(`SELECT COUNT(*) AS n FROM deliveries WHERE state = 'needs_attention'`),
	]);
	return {
		open: open.results as Alerts['open'],
		disabled: (disabled.results as { name: string }[]).map((r) => r.name),
		needs: (needs.results[0] as { n: number } | undefined)?.n ?? 0,
	};
}
