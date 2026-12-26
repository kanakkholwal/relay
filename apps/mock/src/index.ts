import { MOCK_MODES, type MockControl, type MockMode, type ReceivedRow, type ReceiverState } from '@relay/shared';
import { WorkerEntrypoint } from 'cloudflare:workers';

const RECEIVER_PATH = /^\/r\/([a-z0-9_-]{1,40})\/?$/;
const BODY_EXCERPT = 2048;

type Mode = MockMode;

interface Answer {
	status: number;
	body: unknown;
	delayMs?: number;
}

/** What each mode answers. `timeout` outlasts the relay's 10s limit on purpose. */
function answer(mode: Mode, flakyPercent: number): Answer {
	switch (mode) {
		case 'ok':
			return { status: 200, body: { received: true } };
		case 'error':
			return { status: 500, body: { error: 'Something broke in the webhook handler' } };
		case 'slow':
			return { status: 200, body: { received: true, note: 'took 3s' }, delayMs: 3000 };
		case 'timeout':
			return { status: 200, body: { received: true, note: 'too late' }, delayMs: 15_000 };
		case 'flaky':
			return Math.random() * 100 < flakyPercent
				? { status: 500, body: { error: 'Intermittent failure' } }
				: { status: 200, body: { received: true } };
		case 'down':
			return { status: 503, body: { error: 'Service Unavailable' } };
		case 'gone':
			return { status: 410, body: { error: 'This endpoint has been removed' } };
	}
}

/** Playground controls for the web app over a service binding: modes and what each fake app received. */
export class Control extends WorkerEntrypoint<Env> implements MockControl {
	async receivers(): Promise<ReceiverState[]> {
		const db = this.env.DB;
		const [list, recent] = await db.batch([
			db.prepare(
				`SELECT r.id, r.name, r.mode, r.flaky_percent, COUNT(x.id) AS total, COUNT(DISTINCT x.webhook_id) AS unique_events
				 FROM receivers r LEFT JOIN received x ON x.receiver_id = r.id GROUP BY r.id ORDER BY r.id DESC`,
			),
			db.prepare(
				`SELECT * FROM (
				   SELECT x.id, x.receiver_id, x.received_at, x.webhook_id, x.attempt, x.mode, x.status,
				     (SELECT COUNT(*) FROM received y WHERE y.receiver_id = x.receiver_id AND y.webhook_id = x.webhook_id) AS copies,
				     ROW_NUMBER() OVER (PARTITION BY x.receiver_id ORDER BY x.id DESC) AS rn
				   FROM received x) WHERE rn <= 30 ORDER BY id DESC`,
			),
		]);
		const rows = recent.results as (ReceivedRow & { receiver_id: string })[];
		return (list.results as Omit<ReceiverState, 'recent'>[]).map((r) => ({
			...r,
			recent: rows.filter((x) => x.receiver_id === r.id),
		}));
	}

	async setMode(id: string, mode: Mode, flakyPercent = 50): Promise<void> {
		if (!MOCK_MODES.includes(mode)) throw new Error(`Unknown mode ${mode}`);
		const pct = Math.min(100, Math.max(0, Math.round(flakyPercent)));
		await this.env.DB.prepare('UPDATE receivers SET mode = ?, flaky_percent = ?, updated_at = ? WHERE id = ?')
			.bind(mode, pct, Date.now(), id)
			.run();
	}

	async clear(): Promise<void> {
		await this.env.DB.prepare('DELETE FROM received').run();
	}
}

export default {
	async fetch(req, env, ctx) {
		const match = new URL(req.url).pathname.match(RECEIVER_PATH);
		if (!match || req.method !== 'POST')
			return new Response('Mock receivers take POST /r/<receiver id>.\n', { status: 404 });

		const receiver = await env.DB.prepare('SELECT mode, flaky_percent FROM receivers WHERE id = ?')
			.bind(match[1])
			.first<{ mode: Mode; flaky_percent: number }>();
		if (!receiver) return new Response('No mock receiver with this id.\n', { status: 404 });

		const body = await req.text();
		const out = answer(receiver.mode, receiver.flaky_percent);
		// Logged before any delay, so requests the relay gave up waiting on still show in the playground.
		ctx.waitUntil(
			env.DB.prepare(
				`INSERT INTO received (receiver_id, received_at, webhook_id, attempt, mode, status, headers, body)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			)
				.bind(
					match[1],
					Date.now(),
					req.headers.get('webhook-id'),
					Number(req.headers.get('x-relay-attempt')) || null,
					receiver.mode,
					out.status,
					JSON.stringify([...req.headers]),
					body.slice(0, BODY_EXCERPT),
				)
				.run(),
		);
		if (out.delayMs) await new Promise((r) => setTimeout(r, out.delayMs));
		return Response.json(out.body, { status: out.status });
	},
} satisfies ExportedHandler<Env>;
