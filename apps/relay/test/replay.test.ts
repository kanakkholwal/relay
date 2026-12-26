import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { runLane } from '../src/deliver';
import { previewReplay, replay } from '../src/replay';
import { receive, receiver, rows, seed, T0 } from './helpers';

const ok = () => new Response(null, { status: 200 });
const down = () => new Response('down', { status: 503 });

/** Two events that ran out of retries on dst_1, while dst_2 got both. */
async function exhausted() {
	await seed([
		{ id: 'dst_1', url: 'https://orders.test/hook', retryWindowMs: 20_000 },
		{ id: 'dst_2', url: 'https://analytics.test/hook' },
	]);
	await receive('evt_a');
	await receive('evt_b', T0 + 1);
	const lane = receiver(down);
	for (let i = 0; i < 10; i++) {
		const next = await runLane(env.DB, 'dst_1', lane.deps);
		if (next === null) break;
		lane.clock.t = next;
	}
	await runLane(env.DB, 'dst_2', receiver(ok).deps);
	return lane.clock.t;
}

describe('replay', () => {
	it('sends needs_attention deliveries again with the same webhook-id and a fresh retry window', async () => {
		const now = await exhausted();
		expect(await rows(`SELECT COUNT(*) AS n FROM deliveries WHERE state = 'needs_attention'`)).toEqual([{ n: 2 }]);

		const filter = { destinationId: 'dst_1', states: ['needs_attention' as const] };
		expect((await previewReplay(env.DB, filter)).count).toBe(2);
		expect(await replay(env.DB, filter, now)).toEqual({ replayed: 2, destinationIds: ['dst_1'] });

		const { got, deps, clock } = receiver(ok);
		clock.t = now + 1000;
		await runLane(env.DB, 'dst_1', deps);
		const ids = await rows<{ id: string }>('SELECT id FROM events ORDER BY id');
		expect(got.map((r) => r.headers.get('webhook-id')).sort()).toEqual(ids.map((e) => e.id));
		expect(await rows(`SELECT state, first_failed_at FROM deliveries WHERE destination_id = 'dst_1'`)).toEqual([
			{ state: 'delivered', first_failed_at: null },
			{ state: 'delivered', first_failed_at: null },
		]);
		expect(await rows(`SELECT trigger, COUNT(*) AS n FROM attempts WHERE trigger = 'bulk_replay'`)).toEqual([
			{ trigger: 'bulk_replay', n: 2 },
		]);
	});

	it('leaves delivered events alone unless asked, and never touches another destination', async () => {
		const now = await exhausted();
		const r = await replay(env.DB, { destinationId: 'dst_2', states: ['needs_attention'] }, now);
		expect(r.replayed).toBe(0);
		const again = await replay(env.DB, { destinationId: 'dst_2', states: ['delivered'] }, now);
		expect(again.replayed).toBe(2);
		expect(
			await rows(`SELECT COUNT(*) AS n FROM deliveries WHERE destination_id = 'dst_1' AND state = 'needs_attention'`),
		).toEqual([{ n: 2 }]);
	});

	it('skips a destination disabled after 410 and an in-flight delivery', async () => {
		const now = await exhausted();
		const [one] = await rows<{ id: string }>(`SELECT id FROM deliveries WHERE destination_id = 'dst_1' LIMIT 1`);
		await env.DB.prepare(`UPDATE deliveries SET state = 'delivering' WHERE id = ?`).bind(one.id).run();
		await env.DB.prepare(`UPDATE destinations SET disabled_at = ? WHERE id = 'dst_2'`).bind(now).run();

		const all = await rows<{ id: string }>('SELECT id FROM deliveries');
		const preview = await previewReplay(env.DB, { deliveryIds: all.map((d) => d.id) });
		expect(preview.disabled).toBe(2);
		expect((await replay(env.DB, { deliveryIds: all.map((d) => d.id) }, now)).replayed).toBe(1);
		expect(await env.DB.prepare('SELECT state FROM deliveries WHERE id = ?').bind(one.id).first('state')).toBe(
			'delivering',
		);
	});

	it('pulls the probe to now when the circuit is open', async () => {
		await seed([{ id: 'dst_1', url: 'https://orders.test/hook' }]);
		for (let i = 0; i < 6; i++) await receive(`evt_${i}`, T0 + i);
		const { deps, clock } = receiver(down);
		await runLane(env.DB, 'dst_1', deps);
		expect(await env.DB.prepare('SELECT circuit FROM destinations').first('circuit')).toBe('open');

		await replay(env.DB, { destinationId: 'dst_1', states: ['retrying'] }, clock.t + 500);
		expect(await env.DB.prepare('SELECT next_probe_at FROM destinations').first('next_probe_at')).toBe(clock.t + 500);
	});
});
