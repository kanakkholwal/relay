import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { INTERRUPTED, runLane } from '../src/deliver';
import { sign } from '../src/sign';
import { receive, receiver, SECRET, seed, T0 } from './helpers';

async function seedOne() {
	await seed([{ id: 'dst_1', url: 'https://orders.test/hook' }]);
}

const delivery = () => env.DB.prepare(`SELECT * FROM deliveries`).first<Record<string, unknown>>();
const attempts = async () =>
	(await env.DB.prepare(`SELECT n, trigger, status, error, finished_at FROM attempts ORDER BY n`).all()).results;

beforeEach(seedOne);

describe('delivery lane', () => {
	it('delivers with the sender headers, a stable webhook-id and a valid signature', async () => {
		const eventId = await receive('evt_1');
		const { got, deps } = receiver(() => new Response('thanks', { status: 200 }));

		expect(await runLane(env.DB, 'dst_1', deps)).toBeNull();

		expect(got).toHaveLength(1);
		const req = got[0];
		expect(req.headers.get('stripe-signature')).toBe('t=1,v1=abc');
		expect(req.headers.get('webhook-id')).toBe(eventId);
		const body = new Uint8Array(await req.arrayBuffer());
		const ts = Number(req.headers.get('webhook-timestamp'));
		expect(req.headers.get('webhook-signature')).toBe(await sign(SECRET, eventId, ts, body));

		expect(await delivery()).toMatchObject({ state: 'delivered', attempts: 1, last_status: 200, claim: null });
		expect(await attempts()).toEqual([{ n: 1, trigger: 'auto', status: 200, error: null, finished_at: T0 + 1000 }]);
	});

	it('records a failure and schedules a retry with backoff', async () => {
		await receive('evt_2');
		const { deps } = receiver(() => new Response('down', { status: 500, statusText: 'Internal Server Error' }));

		const next = await runLane(env.DB, 'dst_1', deps);

		// Attempt 1 failed: equal jitter over 10s with random 0.5 gives 7.5s.
		expect(next).toBe(T0 + 1000 + 7500);
		expect(await delivery()).toMatchObject({ state: 'retrying', last_status: 500, first_failed_at: T0 + 1000 });
		expect(await attempts()).toEqual([
			{ n: 1, trigger: 'auto', status: 500, error: 'HTTP 500 Internal Server Error', finished_at: T0 + 1000 },
		]);
	});

	it('describes a timeout in words', async () => {
		await receive('evt_3');
		const { deps } = receiver(() => Promise.reject(new DOMException('timed out', 'TimeoutError')));
		await runLane(env.DB, 'dst_1', deps);
		expect((await attempts())[0]).toMatchObject({ status: null, error: 'No response within 10s.' });
	});

	it('reclaims a delivery whose worker died mid-attempt and sends it again with the same webhook-id', async () => {
		const eventId = await receive('evt_4');
		// The crash: the delivery is claimed and its attempt started, then nothing is ever written back.
		await env.DB.batch([
			env.DB.prepare(
				`UPDATE deliveries SET state = 'delivering', attempts = 1, claim = 'dead', lease_until = ? WHERE event_id = ?`,
			).bind(T0 + 25_000, eventId),
			env.DB.prepare(
				`INSERT INTO attempts (id, delivery_id, n, trigger, started_at) SELECT 'att_dead', id, 1, 'auto', ? FROM deliveries`,
			).bind(T0),
		]);
		const { got, deps, clock } = receiver(() => new Response(null, { status: 204 }));

		clock.t = T0 + 20_000;
		expect(await runLane(env.DB, 'dst_1', deps)).toBe(T0 + 25_000);
		expect(got).toHaveLength(0);

		clock.t = T0 + 26_000;
		await runLane(env.DB, 'dst_1', deps);
		expect(got.map((r) => r.headers.get('webhook-id'))).toEqual([eventId]);
		expect(await delivery()).toMatchObject({ state: 'delivered', attempts: 2 });
		expect(await attempts()).toEqual([
			{ n: 1, trigger: 'auto', status: null, error: INTERRUPTED, finished_at: null },
			{ n: 2, trigger: 'auto', status: 204, error: null, finished_at: T0 + 26_000 },
		]);
	});
});
