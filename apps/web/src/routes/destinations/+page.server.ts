import { newSigningSecret, ulid } from '@relay/shared';
import { fail } from '@sveltejs/kit';
import { db, read } from '#lib/server/db.js';
import type { Actions, PageServerLoad } from './$types';

export interface DestinationRow {
	id: string;
	name: string;
	url: string;
	signing_secret: string;
	circuit: string;
	failing_since: number | null;
	retry_window_ms: number;
	disabled_at: number | null;
	sending: number;
	retrying: number;
	needs: number;
	delivered_24h: number;
	last_delivered_at: number | null;
}

export const load: PageServerLoad = async ({ locals }) => {
	const d1 = db();
	const now = Date.now();
	const [destinations, subscriptions, sources] = await read('destinations', () =>
		Promise.all([
			d1
				.prepare(
					`SELECT d.id, d.name, d.url, d.signing_secret, d.circuit, d.failing_since, d.disabled_at, d.retry_window_ms,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state IN ('pending', 'delivering')) AS sending,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'retrying') AS retrying,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'needs_attention') AS needs,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'delivered' AND x.delivered_at > ?1) AS delivered_24h,
					   (SELECT MAX(delivered_at) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'delivered') AS last_delivered_at
					 FROM destinations d ORDER BY d.created_at`,
				)
				.bind(now - 86_400_000)
				.all<DestinationRow>(),
			d1
				.prepare(
					`SELECT sub.destination_id, s.name AS source_name, sub.event_types
					 FROM subscriptions sub JOIN sources s ON s.id = sub.source_id ORDER BY s.created_at`,
				)
				.all<{ destination_id: string; source_name: string; event_types: string | null }>(),
			d1.prepare('SELECT id, name FROM sources ORDER BY created_at').all<{ id: string; name: string }>(),
		]),
	);
	return {
		destinations: destinations.results,
		subscriptions: subscriptions.results.map((s) => ({
			...s,
			event_types: s.event_types ? (JSON.parse(s.event_types) as string[]) : null,
		})),
		sources: sources.results,
		now,
		tz: locals.tz,
	};
};

function parseUrl(raw: string): string | null {
	try {
		const url = new URL(raw);
		return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
	} catch {
		return null;
	}
}

export const actions: Actions = {
	// Events marked needs_attention while it was disabled stay that way until replayed.
	enable: async ({ request }) => {
		const id = String((await request.formData()).get('id') ?? '');
		const d1 = db();
		try {
			await d1
				.prepare(
					`UPDATE destinations SET disabled_at = NULL, circuit = 'closed', consecutive_failures = 0, failing_since = NULL,
					   circuit_opened_at = NULL, next_probe_at = NULL WHERE id = ?`,
				)
				.bind(id)
				.run();
		} catch (err) {
			console.error('enable destination failed', err);
			return fail(503, { errors: { form: 'Could not re-enable the destination. Try again.' }, values: null });
		}
		return { enabled: id };
	},
	create: async ({ request }) => {
		const form = await request.formData();
		const name = String(form.get('name') ?? '').trim();
		const rawUrl = String(form.get('url') ?? '').trim();
		const sourceIds = form.getAll('sources').map(String);
		const types = String(form.get('event_types') ?? '')
			.split(/[\s,]+/)
			.filter(Boolean);
		const values = { name, url: rawUrl, sources: sourceIds, event_types: types.join(', ') };

		const errors: Record<string, string> = {};
		if (!name) errors.name = 'Give it a name you will recognise in an alert, like "Orders app".';
		else if (name.length > 60) errors.name = 'Keep the name under 60 characters.';
		const url = parseUrl(rawUrl);
		if (!url) errors.url = 'Enter a full URL starting with https://';
		if (sourceIds.length === 0)
			errors.sources = 'Pick at least one source, or this destination will never get an event.';
		if (Object.keys(errors).length) return fail(400, { errors, values });

		const d1 = db();
		const id = `dst_${ulid()}`;
		const now = Date.now();
		const eventTypes = types.length ? JSON.stringify(types) : null;
		try {
			await d1.batch([
				d1
					.prepare('INSERT INTO destinations (id, name, url, signing_secret, created_at) VALUES (?, ?, ?, ?, ?)')
					.bind(id, name, url, newSigningSecret(), now),
				...sourceIds.map((sourceId) =>
					d1
						.prepare('INSERT INTO subscriptions (source_id, destination_id, event_types) VALUES (?, ?, ?)')
						.bind(sourceId, id, eventTypes),
				),
			]);
		} catch (err) {
			console.error('create destination failed', err);
			return fail(503, { errors: { form: 'Could not save the destination. Nothing was created; try again.' }, values });
		}
		return { created: name };
	},
};
