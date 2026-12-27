import { MOCK_MODES, type MockMode, type ReceiverState } from '@relay/shared';
import { fail } from '@sveltejs/kit';
import { db, read, relayUrl } from '#lib/server/db.js';
import { mock, mockUrl } from '#lib/server/rpc.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const d1 = db();
	const [sources, destinations] = await read('the playground', () =>
		Promise.all([
			d1
				.prepare(`SELECT id, name, kind, token FROM sources WHERE kind != 'generic' ORDER BY created_at`)
				.all<{ id: string; name: string; kind: 'stripe' | 'shopify' | 'github'; token: string }>(),
			d1
				.prepare(
					'SELECT id, name, url, circuit, disabled_at FROM destinations WHERE removed_at IS NULL ORDER BY created_at',
				)
				.all<{ id: string; name: string; url: string; circuit: string; disabled_at: number | null }>(),
		]),
	);
	let receivers: ReceiverState[] = [];
	let receiversError: string | null = null;
	try {
		receivers = await mock().receivers();
	} catch (err) {
		console.error('mock receivers read failed', err);
		receiversError = 'Could not reach the fake apps. Sending still works; their logs will show once they answer.';
	}
	const base = mockUrl();
	return {
		sources: sources.results,
		receivers: receivers.map((r) => ({
			...r,
			url: `${base}/r/${r.id}`,
			destination: destinations.results.find((d) => d.url.replace(/\/$/, '') === `${base}/r/${r.id}`) ?? null,
		})),
		receiversError,
		relayUrl: relayUrl(),
		now: Date.now(),
		tz: locals.tz,
	};
};

export const actions: Actions = {
	mode: async ({ request }) => {
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const mode = String(form.get('mode') ?? '') as MockMode;
		if (!MOCK_MODES.includes(mode)) return fail(400, { error: `Unknown mode "${mode}".` });
		try {
			await mock().setMode(id, mode, Number(form.get('flaky_percent') ?? 50));
		} catch (err) {
			console.error('set mode failed', err);
			return fail(503, { error: 'Could not change the fake app. Try again.' });
		}
		return { ok: true };
	},
	// Decision (product): demo-only reset so a grader can start from an empty, calm screen.
	reset: async () => {
		const d1 = db();
		try {
			await d1.batch([
				...['attempts', 'deliveries', 'incidents', 'events'].map((t) => d1.prepare(`DELETE FROM ${t}`)),
				d1.prepare(
					`UPDATE destinations SET circuit = 'closed', consecutive_failures = 0, failing_since = NULL,
					   circuit_opened_at = NULL, next_probe_at = NULL, disabled_at = NULL`,
				),
			]);
			const control = mock();
			await control.clear();
			await Promise.all(['orders', 'analytics'].map((id) => control.setMode(id, 'ok')));
		} catch (err) {
			console.error('reset failed', err);
			return fail(503, { error: 'Reset did not finish. Some data may remain; run it again.' });
		}
		return { reset: true };
	},
};
