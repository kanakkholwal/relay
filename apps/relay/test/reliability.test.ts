import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { probeDelay } from '../src/circuit';
import { GONE, runLane } from '../src/deliver';
import { backoff } from '../src/policy';
import { receive, receiver, rows, seed, T0 } from './helpers';

const fail = (status = 503) => new Response('down', { status, statusText: 'Service Unavailable' });

describe('retry schedule', () => {
	it('doubles from 10s to a 1h ceiling, with half of each delay fixed', () => {
		const ceilings = Array.from({ length: 11 }, (_, i) => backoff(i + 1, () => 1) / 1000);
		expect(ceilings).toEqual([10, 20, 40, 80, 160, 320, 640, 1280, 2560, 3600, 3600]);
		expect(backoff(3, () => 0)).toBe(20_000);
		expect(Array.from({ length: 7 }, (_, k) => probeDelay(k) / 1000)).toEqual([10, 20, 40, 80, 160, 300, 300]);
	});

	it('retries on that schedule, then moves the delivery to needs_attention once the window is spent', async () => {
		await seed([{ id: 'dst_1', url: 'https://orders.test/hook', retryWindowMs: 30_000 }]);
		await receive('evt_1');
		const { deps, clock } = receiver(() => fail(500));

		for (let i = 0; i < 10; i++) {
			const next = await runLane(env.DB, 'dst_1', deps);
			if (next === null) break;
			clock.t = next;
		}

		// random() is 0.5, so delays are 7.5s, 15s, 30s. The 4th attempt lands 52.5s after the first failure.
		const started = await rows<{ started_at: number }>('SELECT started_at FROM attempts ORDER BY n');
		expect(started.map((a) => (a.started_at - T0) / 1000)).toEqual([1, 8.5, 23.5, 53.5]);
		expect(await env.DB.prepare('SELECT state, gave_up_at FROM deliveries').first()).toEqual({
			state: 'needs_attention',
			gave_up_at: T0 + 53_500,
		});
	});
});

describe('circuit breaker', () => {
	it('stops sending after 5 failures in a row, probes alone, and drains the backlog when the app answers', async () => {
		await seed([{ id: 'dst_1', url: 'https://orders.test/hook' }]);
		for (let i = 0; i < 6; i++) await receive(`evt_${i}`, T0 + i);
		let up = false;
		const { got, deps, clock } = receiver(() => (up ? new Response(null, { status: 200 }) : fail()));

		expect(await runLane(env.DB, 'dst_1', deps)).toBe(T0 + 1000 + 10_000);
		expect(got).toHaveLength(5);
		expect(await env.DB.prepare('SELECT circuit FROM destinations').first('circuit')).toBe('open');
		expect(await rows('SELECT started_at, ended_at, cause FROM incidents')).toEqual([
			{ started_at: T0 + 1000, ended_at: null, cause: 'HTTP 503 Service Unavailable' },
		]);

		// Before the probe is due, nothing goes out, however many deliveries are waiting.
		clock.t = T0 + 5000;
		await runLane(env.DB, 'dst_1', deps);
		expect(got).toHaveLength(5);

		clock.t = T0 + 11_000;
		expect(await runLane(env.DB, 'dst_1', deps)).toBe(T0 + 11_000 + 20_000);
		expect(got).toHaveLength(6);

		up = true;
		clock.t = T0 + 31_000;
		expect(await runLane(env.DB, 'dst_1', deps)).toBeNull();
		expect(got).toHaveLength(12);
		expect(await rows('SELECT state, COUNT(*) AS n FROM deliveries GROUP BY state')).toEqual([
			{ state: 'delivered', n: 6 },
		]);
		expect(await rows(`SELECT COUNT(*) AS n FROM attempts WHERE trigger = 'probe'`)).toEqual([{ n: 2 }]);
		expect(await env.DB.prepare('SELECT circuit, consecutive_failures FROM destinations').first()).toEqual({
			circuit: 'closed',
			consecutive_failures: 0,
		});
		expect(await env.DB.prepare('SELECT ended_at FROM incidents').first('ended_at')).toBe(T0 + 31_000);
	});

	it('a 410 disables the destination and marks what was waiting, instead of retrying', async () => {
		await seed([{ id: 'dst_1', url: 'https://orders.test/hook' }]);
		await env.DB.prepare('UPDATE destinations SET max_concurrency = 1').run();
		for (let i = 0; i < 3; i++) await receive(`evt_${i}`, T0 + i);
		const { got, deps } = receiver(() => new Response(null, { status: 410 }));

		expect(await runLane(env.DB, 'dst_1', deps)).toBeNull();

		expect(got).toHaveLength(1);
		expect(await env.DB.prepare('SELECT disabled_at FROM destinations').first('disabled_at')).toBe(T0 + 1000);
		const states = await rows<{ state: string; last_error: string }>(
			'SELECT state, last_error FROM deliveries ORDER BY created_at',
		);
		expect(states.map((s) => s.state)).toEqual(['needs_attention', 'needs_attention', 'needs_attention']);
		expect(states[0].last_error).toBe(GONE);
		expect(states[1].last_error).toContain('disabled');

		await receive('evt_after', T0 + 5000);
		expect(await rows('SELECT COUNT(*) AS n FROM deliveries')).toEqual([{ n: 3 }]);
	});
});

describe('isolation', () => {
	it('a hung destination does not delay a healthy one, and ingest keeps accepting', async () => {
		await seed([
			{ id: 'dst_a', url: 'https://a.test/hook' },
			{ id: 'dst_b', url: 'https://b.test/hook' },
		]);
		for (let i = 0; i < 3; i++) await receive(`evt_${i}`, T0 + i);
		let release = () => {};
		const hung = new Promise<void>((r) => {
			release = r;
		});
		const a = receiver(() => hung.then(() => fail(500)));
		const b = receiver(() => new Response(null, { status: 200 }));

		const aRun = runLane(env.DB, 'dst_a', a.deps);
		await runLane(env.DB, 'dst_b', b.deps);
		const accepted = await receive('evt_during_outage', T0 + 2000);

		const byDest = () =>
			rows(
				`SELECT destination_id, state, COUNT(*) AS n, MAX(attempts) AS attempts FROM deliveries
				 WHERE event_id != ? GROUP BY destination_id, state ORDER BY destination_id`,
				accepted,
			);
		expect(await byDest()).toEqual([
			{ destination_id: 'dst_a', state: 'delivering', n: 3, attempts: 1 },
			{ destination_id: 'dst_b', state: 'delivered', n: 3, attempts: 1 },
		]);
		expect(accepted).toMatch(/^[0-9A-Z]{26}$/);

		release();
		await aRun;
		expect(await byDest()).toEqual([
			{ destination_id: 'dst_a', state: 'retrying', n: 3, attempts: 1 },
			{ destination_id: 'dst_b', state: 'delivered', n: 3, attempts: 1 },
		]);
		expect(a.got.every((r) => r.url === 'https://a.test/hook')).toBe(true);
		expect(b.got).toHaveLength(3);
		expect(new Set(b.got.map((r) => r.headers.get('webhook-id'))).size).toBe(3);
	});
});
