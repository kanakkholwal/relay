export const OPEN_AFTER = 5;
const PROBE_BASE_MS = 10_000;
const PROBE_MAX_MS = 300_000;

/** Wait before probe k (0-based) while a destination's circuit is open: 10s, 20s, 40s ... capped at 5 min. */
export function probeDelay(k: number): number {
	return Math.min(PROBE_BASE_MS * 2 ** Math.max(0, k), PROBE_MAX_MS);
}

export const gaveUpMessage = (windowMs: number) =>
	`Not sent: the app did not answer for the whole retry window (${Math.round(windowMs / 60_000)} min).`;

/**
 * Statements for a 2xx. Resets the failure streak; if the circuit was open, also makes every held
 * retry due now (drained oldest first at the concurrency cap), ends the incident and closes the circuit.
 */
export function recordSuccess(db: D1Database, destinationId: string, now: number): D1PreparedStatement[] {
	return [
		db
			.prepare(
				`UPDATE deliveries SET next_attempt_at = ?1 WHERE destination_id = ?2 AND state = 'retrying' AND next_attempt_at > ?1
				   AND EXISTS (SELECT 1 FROM destinations WHERE id = ?2 AND circuit = 'open')`,
			)
			.bind(now, destinationId),
		db
			.prepare('UPDATE incidents SET ended_at = ? WHERE destination_id = ? AND ended_at IS NULL')
			.bind(now, destinationId),
		db
			.prepare(
				`UPDATE destinations SET consecutive_failures = 0, failing_since = NULL, circuit = 'closed',
				   circuit_opened_at = NULL, next_probe_at = NULL WHERE id = ?`,
			)
			.bind(destinationId),
	];
}

/**
 * Counts a failed attempt. The 5th failure in a row opens the circuit and an incident: deliveries wait
 * without burning attempts while one probe at a time checks the app. A failed probe pushes the next one
 * out and gives up on deliveries older than the retry window.
 */
export async function recordFailure(
	db: D1Database,
	dest: { id: string; retry_window_ms: number },
	error: string | null,
	started: number,
	now: number,
): Promise<void> {
	const row = await db
		.prepare(
			`UPDATE destinations SET consecutive_failures = consecutive_failures + 1, failing_since = COALESCE(failing_since, ?)
			 WHERE id = ? RETURNING consecutive_failures, circuit, failing_since`,
		)
		.bind(started, dest.id)
		.first<{ consecutive_failures: number; circuit: string; failing_since: number }>();
	if (!row || row.consecutive_failures < OPEN_AFTER) return;

	if (row.circuit === 'closed') {
		await db.batch([
			db
				.prepare(
					`UPDATE destinations SET circuit = 'open', circuit_opened_at = ?, next_probe_at = ? WHERE id = ? AND circuit = 'closed'`,
				)
				.bind(now, now + probeDelay(0), dest.id),
			db
				.prepare(
					`INSERT INTO incidents (id, destination_id, started_at, opened_at, cause) VALUES (?, ?, ?, ?, ?)
					 ON CONFLICT DO NOTHING`,
				)
				.bind(`inc_${crypto.randomUUID()}`, dest.id, row.failing_since, now, error),
		]);
		return;
	}

	await db.batch([
		db
			.prepare('UPDATE destinations SET next_probe_at = ? WHERE id = ?')
			.bind(now + probeDelay(row.consecutive_failures - OPEN_AFTER), dest.id),
		db
			.prepare(
				`UPDATE deliveries SET state = 'needs_attention', gave_up_at = ?1, last_error = COALESCE(last_error, ?2)
				 WHERE destination_id = ?3 AND state IN ('pending', 'retrying') AND COALESCE(first_failed_at, created_at) <= ?4`,
			)
			.bind(now, gaveUpMessage(dest.retry_window_ms), dest.id, now - dest.retry_window_ms),
	]);
}
