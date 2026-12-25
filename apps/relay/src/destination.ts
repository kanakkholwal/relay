import { DurableObject } from 'cloudflare:workers';
import { runLane } from './deliver';

/**
 * One per destination: a scheduler with an alarm, so each app gets its own lane and a slow app
 * only fills its own. Decision (architecture): delivery state lives in D1, not here; this object
 * stores only which destination it serves.
 */
export class Destination extends DurableObject<Env> {
	async kick(destinationId: string): Promise<void> {
		if ((await this.ctx.storage.get('id')) !== destinationId) await this.ctx.storage.put('id', destinationId);
		const at = await this.ctx.storage.getAlarm();
		if (at === null || at > Date.now()) await this.ctx.storage.setAlarm(Date.now());
	}

	async alarm(): Promise<void> {
		const id = await this.ctx.storage.get<string>('id');
		if (!id) return;
		const next = await runLane(this.env.DB, id, {
			fetch: (input, init) => fetch(input, init),
			now: Date.now,
			random: Math.random,
		});
		if (next === null) return;
		// A kick during this run may already have set an earlier alarm; never push it later.
		const current = await this.ctx.storage.getAlarm();
		if (current === null || current > next) await this.ctx.storage.setAlarm(Math.max(next, Date.now()));
	}
}

export async function kick(env: Env, destinationIds: string[]): Promise<void> {
	await Promise.all(
		destinationIds.map((id) =>
			env.DESTINATION.get(env.DESTINATION.idFromName(id))
				.kick(id)
				.catch((err) => console.error(`kick ${id} failed; the sweeper will retry`, err)),
		),
	);
}

/** Cron safety net: kicks every destination with overdue work, so a lost kick or alarm costs at most a minute. */
export async function sweep(env: Env, now = Date.now()): Promise<void> {
	const { results } = await env.DB.prepare(
		`SELECT DISTINCT destination_id AS id FROM deliveries
		 WHERE (state IN ('pending', 'retrying') AND next_attempt_at <= ?1) OR (state = 'delivering' AND lease_until < ?1)`,
	)
		.bind(now)
		.all<{ id: string }>();
	await kick(
		env,
		results.map((r) => r.id),
	);
}
