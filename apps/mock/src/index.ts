const RECEIVER_PATH = /^\/r\/([a-z0-9_-]{1,40})\/?$/;
const BODY_EXCERPT = 2048;

type Mode = 'ok' | 'error' | 'slow' | 'timeout' | 'flaky' | 'down' | 'gone';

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
			return { status: 500, body: { error: 'Something broke in the order handler' } };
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
