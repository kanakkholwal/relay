import { error, fail } from '@sveltejs/kit';
import { db, read } from '#lib/server/db.js';
import { relay } from '#lib/server/rpc.js';
import type { Actions, PageServerLoad } from './$types';

export interface EventDetail {
	id: string;
	received_at: number;
	event_type: string;
	dedupe_key: string | null;
	customer: string | null;
	headers: string;
	body: string;
	body_encoding: string;
	body_bytes: number;
	source_name: string;
	source_kind: string;
}

export interface DeliveryDetail {
	id: string;
	destination_id: string;
	destination_name: string;
	destination_url: string;
	disabled_at: number | null;
	circuit: string;
	state: string;
	attempts: number;
	next_attempt_at: number | null;
	delivered_at: number | null;
	last_error: string | null;
}

export interface AttemptRow {
	id: string;
	delivery_id: string;
	n: number;
	trigger: string;
	started_at: number;
	finished_at: number | null;
	status: number | null;
	latency_ms: number | null;
	response_headers: string | null;
	response_body: string | null;
	error: string | null;
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const d1 = db();
	const [event, deliveries, attempts] = await read('this event', () =>
		d1.batch([
			d1
				.prepare(
					`SELECT e.id, e.received_at, e.event_type, e.dedupe_key, e.customer, e.headers, e.body, e.body_encoding,
					   e.body_bytes, s.name AS source_name, s.kind AS source_kind
					 FROM events e JOIN sources s ON s.id = e.source_id WHERE e.id = ?`,
				)
				.bind(params.id),
			d1
				.prepare(
					`SELECT d.id, d.destination_id, dst.name AS destination_name, dst.url AS destination_url, dst.disabled_at,
					   dst.circuit, d.state, d.attempts, d.next_attempt_at, d.delivered_at, d.last_error
					 FROM deliveries d JOIN destinations dst ON dst.id = d.destination_id WHERE d.event_id = ? ORDER BY dst.created_at`,
				)
				.bind(params.id),
			d1
				.prepare(
					`SELECT a.* FROM attempts a JOIN deliveries d ON d.id = a.delivery_id WHERE d.event_id = ?
					 ORDER BY a.started_at DESC, a.n DESC`,
				)
				.bind(params.id),
		]),
	);
	const row = event.results[0] as EventDetail | undefined;
	if (!row) error(404, 'No event with this id. It may have been from a demo reset.');
	return {
		event: row,
		deliveries: deliveries.results as DeliveryDetail[],
		attempts: attempts.results as AttemptRow[],
		now: Date.now(),
		tz: locals.tz,
	};
};

export const actions: Actions = {
	replay: async ({ request }) => {
		const id = String((await request.formData()).get('delivery_id') ?? '');
		try {
			const { replayed } = await relay().replay({ deliveryIds: [id] });
			if (!replayed) return fail(409, { error: 'Not replayed: it is being sent right now, or its app is disabled.' });
			return { replayed: id };
		} catch (err) {
			console.error('replay failed', err);
			return fail(503, { error: 'Could not start the replay. Nothing was changed; try again.' });
		}
	},
};
