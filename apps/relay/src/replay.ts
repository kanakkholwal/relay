import type { ReplayFilter, ReplayPreview, ReplayState } from '@relay/shared';

const REPLAYABLE: ReplayState[] = ['needs_attention', 'retrying', 'delivered'];

function where(filter: ReplayFilter): { sql: string; params: unknown[] } {
	if ('deliveryIds' in filter) {
		const ids = filter.deliveryIds.slice(0, 500);
		return {
			sql: `d.id IN (${ids.map(() => '?').join(',') || 'NULL'}) AND d.state IN ('needs_attention', 'retrying', 'delivered')`,
			params: ids,
		};
	}
	const states = filter.states.filter((s) => REPLAYABLE.includes(s));
	const parts = [`d.destination_id = ?`, `d.state IN (${states.map(() => '?').join(',') || 'NULL'})`];
	const params: unknown[] = [filter.destinationId, ...states];
	const add = (sql: string, value: unknown) => {
		parts.push(sql);
		params.push(value);
	};
	if (filter.sourceId) add('e.source_id = ?', filter.sourceId);
	if (filter.eventType) add('e.event_type = ?', filter.eventType);
	if (filter.from != null) add('e.received_at >= ?', filter.from);
	if (filter.to != null) add('e.received_at < ?', filter.to);
	return { sql: parts.join(' AND '), params };
}

export async function previewReplay(db: D1Database, filter: ReplayFilter): Promise<ReplayPreview> {
	const w = where(filter);
	const row = await db
		.prepare(
			`SELECT COUNT(*) AS count, COALESCE(SUM(dst.disabled_at IS NOT NULL), 0) AS disabled,
			   COUNT(DISTINCT e.customer) AS customers, MIN(e.received_at) AS oldest, MAX(e.received_at) AS newest
			 FROM deliveries d JOIN events e ON e.id = d.event_id JOIN destinations dst ON dst.id = d.destination_id
			 WHERE ${w.sql}`,
		)
		.bind(...w.params)
		.first<ReplayPreview>();
	return row ?? { count: 0, disabled: 0, customers: 0, oldest: null, newest: null };
}

/**
 * Moves matching deliveries back to pending as new attempts with the same webhook-id, restarting
 * the retry window. In-flight ones are left alone (their claim fence would drop the result).
 * Decision (product): replay is Riya saying "try now", so an open circuit gets its probe pulled to now.
 */
export async function replay(
	db: D1Database,
	filter: ReplayFilter,
	now: number,
): Promise<{ replayed: number; destinationIds: string[] }> {
	const w = where(filter);
	const trigger = 'deliveryIds' in filter ? 'replay' : 'bulk_replay';
	const [updated] = await db.batch<{ destination_id: string }>([
		db
			.prepare(
				`UPDATE deliveries SET state = 'pending', next_attempt_at = ?, next_trigger = ?, first_failed_at = NULL,
				   gave_up_at = NULL, lease_until = NULL, claim = NULL
				 WHERE id IN (
				   SELECT d.id FROM deliveries d JOIN events e ON e.id = d.event_id
				   JOIN destinations dst ON dst.id = d.destination_id AND dst.disabled_at IS NULL
				   WHERE ${w.sql})
				 RETURNING destination_id`,
			)
			.bind(now, trigger, ...w.params),
	]);
	const destinationIds = [...new Set(updated.results.map((r) => r.destination_id))];
	if (destinationIds.length) {
		await db
			.prepare(
				`UPDATE destinations SET next_probe_at = ? WHERE circuit = 'open' AND id IN (${destinationIds.map(() => '?').join(',')})`,
			)
			.bind(now, ...destinationIds)
			.run();
	}
	return { replayed: updated.results.length, destinationIds };
}
