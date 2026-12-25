import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ingest } from '../src/ingest';

const TOKEN = 'src_test_stripe_token';

async function seed() {
	await env.DB.batch([
		env.DB.prepare('DELETE FROM incidents'),
		env.DB.prepare('DELETE FROM attempts'),
		env.DB.prepare('DELETE FROM deliveries'),
		env.DB.prepare('DELETE FROM events'),
		env.DB.prepare('DELETE FROM subscriptions'),
		env.DB.prepare('DELETE FROM destinations'),
		env.DB.prepare('DELETE FROM sources'),
		env.DB.prepare(
			`INSERT INTO sources (id, name, kind, token, created_at) VALUES ('src_1', 'Stripe', 'stripe', ?, 0)`,
		).bind(TOKEN),
	]);
}

function post(body: string, headers: Record<string, string> = {}) {
	return exports.default.fetch(
		new Request(`https://relay.test/in/${TOKEN}`, {
			method: 'POST',
			body,
			headers: { 'content-type': 'application/json', ...headers },
		}),
	);
}

const stripeEvent = (id: string, type = 'payment_intent.succeeded') =>
	JSON.stringify({ id, type, data: { object: {} } });

beforeEach(seed);

describe('accept is durable', () => {
	it('has the raw event in D1 by the time it returns 2xx', async () => {
		const body = stripeEvent('evt_1');
		const res = await post(body, { 'stripe-signature': 't=1,v1=abc' });
		expect(res.status).toBe(200);
		const { id } = await res.json<{ id: string }>();

		const row = await env.DB.prepare('SELECT * FROM events WHERE id = ?').bind(id).first<Record<string, string>>();
		expect(row?.body).toBe(body);
		expect(row?.event_type).toBe('payment_intent.succeeded');
		expect(JSON.parse(row?.headers ?? '[]')).toContainEqual(['stripe-signature', 't=1,v1=abc']);
	});

	it('returns 503 and stores nothing when the write fails', async () => {
		const failingDb = new Proxy(env.DB, {
			get(target, prop) {
				if (prop === 'batch') return () => Promise.reject(new Error('D1_ERROR: storage unavailable'));
				const value = Reflect.get(target, prop);
				return typeof value === 'function' ? value.bind(target) : value;
			},
		});
		const req = new Request(`https://relay.test/in/${TOKEN}`, { method: 'POST', body: stripeEvent('evt_2') });
		const res = await ingest(req, failingDb, TOKEN);

		expect(res.status).toBe(503);
		expect(res.headers.get('retry-after')).toBe('10');
		const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM events').first<number>('n');
		expect(count).toBe(0);
	});

	it('keeps bytes that are not UTF-8 as base64', async () => {
		const res = await exports.default.fetch(
			new Request(`https://relay.test/in/${TOKEN}`, { method: 'POST', body: new Uint8Array([0xff, 0xfe, 0x00]) }),
		);
		const { id } = await res.json<{ id: string }>();
		const row = await env.DB.prepare('SELECT body, body_encoding FROM events WHERE id = ?').bind(id).first();
		expect(row).toEqual({ body: '//4A', body_encoding: 'base64' });
	});
});

describe('dedupe and fan-out', () => {
	it('a sender retry of the same event creates no second event or deliveries', async () => {
		await env.DB.batch([
			env.DB.prepare(
				`INSERT INTO destinations (id, name, url, signing_secret, created_at) VALUES ('dst_1', 'Orders', 'https://x.test', 's', 0)`,
			),
			env.DB.prepare(`INSERT INTO subscriptions (source_id, destination_id) VALUES ('src_1', 'dst_1')`),
		]);
		const first = await (await post(stripeEvent('evt_3'))).json<{ id: string }>();
		const second = await (await post(stripeEvent('evt_3'))).json<{ id: string; duplicate: boolean }>();

		expect(second).toEqual({ id: first.id, duplicate: true });
		expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM events').first('n')).toBe(1);
		expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM deliveries').first('n')).toBe(1);
	});

	it('creates one pending delivery per matching subscription', async () => {
		await env.DB.batch([
			env.DB.prepare(
				`INSERT INTO destinations (id, name, url, signing_secret, created_at) VALUES ('dst_a', 'Orders', 'https://a.test', 's', 0)`,
			),
			env.DB.prepare(
				`INSERT INTO destinations (id, name, url, signing_secret, created_at) VALUES ('dst_b', 'Analytics', 'https://b.test', 's', 0)`,
			),
			env.DB.prepare(`INSERT INTO subscriptions (source_id, destination_id) VALUES ('src_1', 'dst_a')`),
			env.DB.prepare(
				`INSERT INTO subscriptions (source_id, destination_id, event_types) VALUES ('src_1', 'dst_b', '["charge.refunded"]')`,
			),
		]);
		const { id } = await (await post(stripeEvent('evt_4'))).json<{ id: string }>();
		const { results } = await env.DB.prepare('SELECT destination_id, state FROM deliveries WHERE event_id = ?')
			.bind(id)
			.all();
		expect(results).toEqual([{ destination_id: 'dst_a', state: 'pending' }]);
	});
});

describe('rejections', () => {
	it('404s an unknown token with a hint', async () => {
		const res = await exports.default.fetch(
			new Request('https://relay.test/in/nope_nope_nope', { method: 'POST', body: '{}' }),
		);
		expect(res.status).toBe(404);
		expect(await res.text()).toContain('Sources page');
	});

	it('413s a body over the limit', async () => {
		const res = await post('x'.repeat(1_000_001));
		expect(res.status).toBe(413);
	});
});
