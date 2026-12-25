import { env } from 'cloudflare:test';
import type { LaneDeps } from '../src/deliver';
import { ingest } from '../src/ingest';

export const TOKEN = 'src_test_stripe_token';
export const SECRET = `whsec_${btoa('0123456789abcdef01234567')}`;
export const T0 = 1_800_000_000_000;

const TABLES = ['incidents', 'attempts', 'deliveries', 'events', 'subscriptions', 'destinations', 'sources'];

/** Empties every table and adds one Stripe source subscribed by each destination given. */
export async function seed(destinations: { id: string; url: string; retryWindowMs?: number }[]) {
	await env.DB.batch([
		...TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
		env.DB.prepare(
			`INSERT INTO sources (id, name, kind, token, created_at) VALUES ('src_1', 'Stripe', 'stripe', ?, 0)`,
		).bind(TOKEN),
		...destinations.flatMap((d) => [
			env.DB.prepare(
				`INSERT INTO destinations (id, name, url, signing_secret, retry_window_ms, created_at) VALUES (?, ?, ?, ?, ?, 0)`,
			).bind(d.id, d.id, d.url, SECRET, d.retryWindowMs ?? 86_400_000),
			env.DB.prepare(`INSERT INTO subscriptions (source_id, destination_id) VALUES ('src_1', ?)`).bind(d.id),
		]),
	]);
}

export async function receive(id: string, now = T0): Promise<string> {
	const req = new Request(`https://relay.test/in/${TOKEN}`, {
		method: 'POST',
		body: JSON.stringify({ id, type: 'charge.refunded' }),
		headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=abc' },
	});
	return (await (await ingest(req, env.DB, TOKEN, { now })).json<{ id: string }>()).id;
}

/** A receiver that answers with `respond` and remembers every request it got. The clock is shared and settable. */
export function receiver(respond: (req: Request) => Response | Promise<Response>, clock = { t: T0 + 1000 }) {
	const got: Request[] = [];
	const deps: LaneDeps = {
		fetch: async (input, init) => {
			const req = new Request(input, init);
			got.push(req);
			return respond(req);
		},
		now: () => clock.t,
		random: () => 0.5,
	};
	return { got, deps, clock };
}

export const rows = async <T = Record<string, unknown>>(sql: string, ...params: unknown[]) =>
	(
		await env.DB.prepare(sql)
			.bind(...params)
			.all<T>()
	).results;
