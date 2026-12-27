import { newSigningSecret, ulid } from '@relay/shared';
import { fail } from '@sveltejs/kit';
import { db, read, relayUrl } from '#lib/server/db.js';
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

export interface SenderRow {
	id: string;
	name: string;
	kind: 'stripe' | 'shopify' | 'github';
	token: string;
	events_24h: number;
	last_received_at: number | null;
}

export const load: PageServerLoad = async ({ locals }) => {
	const d1 = db();
	const now = Date.now();
	const [destinations, subscriptions, sources] = await read('connections', () =>
		Promise.all([
			d1
				.prepare(
					`SELECT d.id, d.name, d.url, d.signing_secret, d.circuit, d.failing_since, d.disabled_at, d.retry_window_ms,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state IN ('pending', 'delivering')) AS sending,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'retrying') AS retrying,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'needs_attention') AS needs,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'delivered' AND x.delivered_at > ?1) AS delivered_24h,
					   (SELECT MAX(delivered_at) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'delivered') AS last_delivered_at
					 FROM destinations d WHERE d.removed_at IS NULL ORDER BY d.created_at`,
				)
				.bind(now - 86_400_000)
				.all<DestinationRow>(),
			d1
				.prepare(
					`SELECT sub.destination_id, sub.source_id, s.name AS source_name, sub.event_types
					 FROM subscriptions sub JOIN sources s ON s.id = sub.source_id ORDER BY s.created_at`,
				)
				.all<{ destination_id: string; source_id: string; source_name: string; event_types: string | null }>(),
			d1
				.prepare(
					`SELECT s.id, s.name, s.kind, s.token,
					   (SELECT COUNT(*) FROM events e WHERE e.source_id = s.id AND e.received_at > ?1) AS events_24h,
					   (SELECT MAX(received_at) FROM events e WHERE e.source_id = s.id) AS last_received_at
					 FROM sources s WHERE s.kind != 'generic' ORDER BY s.created_at`,
				)
				.bind(now - 86_400_000)
				.all<SenderRow>(),
		]),
	);
	return {
		destinations: destinations.results,
		subscriptions: subscriptions.results.map((s) => ({
			...s,
			event_types: s.event_types ? (JSON.parse(s.event_types) as string[]) : null,
		})),
		sources: sources.results,
		relayUrl: relayUrl(),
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

/** Shared by create and update: the same fields, the same messages. */
function readApp(form: FormData) {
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
	if (sourceIds.length === 0) errors.sources = 'Pick at least one sender, or this app will never get an event.';
	return { name, url, sourceIds, eventTypes: types.length ? JSON.stringify(types) : null, values, errors };
}

const subscribe = (d1: D1Database, id: string, sourceIds: string[], eventTypes: string | null) =>
	sourceIds.map((sourceId) =>
		d1
			.prepare('INSERT INTO subscriptions (source_id, destination_id, event_types) VALUES (?, ?, ?)')
			.bind(sourceId, id, eventTypes),
	);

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
			return fail(503, { errors: { form: 'Could not re-enable the app. Try again.' }, values: null, edit: null });
		}
		return { enabled: id };
	},
	create: async ({ request }) => {
		const app = readApp(await request.formData());
		if (Object.keys(app.errors).length) return fail(400, { errors: app.errors, values: app.values, edit: null });
		const d1 = db();
		const id = `dst_${ulid()}`;
		try {
			await d1.batch([
				d1
					.prepare('INSERT INTO destinations (id, name, url, signing_secret, created_at) VALUES (?, ?, ?, ?, ?)')
					.bind(id, app.name, app.url, newSigningSecret(), Date.now()),
				...subscribe(d1, id, app.sourceIds, app.eventTypes),
			]);
		} catch (err) {
			console.error('create destination failed', err);
			return fail(503, {
				errors: { form: 'Could not save the app. Nothing was created; try again.' },
				values: app.values,
				edit: null,
			});
		}
		return { created: app.name };
	},
	// Decision (product): a new URL applies to deliveries still waiting; delivered history keeps the old one.
	update: async ({ request }) => {
		const form = await request.formData();
		const id = String(form.get('id') ?? '');
		const app = readApp(form);
		if (Object.keys(app.errors).length) return fail(400, { errors: app.errors, values: app.values, edit: id });
		const d1 = db();
		try {
			await d1.batch([
				d1
					.prepare('UPDATE destinations SET name = ?, url = ? WHERE id = ? AND removed_at IS NULL')
					.bind(app.name, app.url, id),
				d1.prepare('DELETE FROM subscriptions WHERE destination_id = ?').bind(id),
				...subscribe(d1, id, app.sourceIds, app.eventTypes),
			]);
		} catch (err) {
			console.error('update destination failed', err);
			return fail(503, {
				errors: { form: 'Could not save the changes. Nothing was changed; try again.' },
				values: app.values,
				edit: id,
			});
		}
		return { updated: app.name };
	},
	/**
	 * Decision (product): removing drops the deliveries still waiting for this app (the events stay
	 * stored and go to other apps) and keeps delivered history so event pages still read true.
	 */
	remove: async ({ request }) => {
		const id = String((await request.formData()).get('id') ?? '');
		const d1 = db();
		const now = Date.now();
		const waiting = `SELECT id FROM deliveries WHERE destination_id = ?1 AND state != 'delivered'`;
		try {
			const row = await d1.prepare('SELECT name FROM destinations WHERE id = ?').bind(id).first<{ name: string }>();
			await d1.batch([
				d1.prepare(`DELETE FROM attempts WHERE delivery_id IN (${waiting})`).bind(id),
				d1.prepare(`DELETE FROM deliveries WHERE id IN (${waiting})`).bind(id),
				d1.prepare('DELETE FROM subscriptions WHERE destination_id = ?').bind(id),
				d1.prepare('UPDATE incidents SET ended_at = ?2 WHERE destination_id = ?1 AND ended_at IS NULL').bind(id, now),
				d1.prepare('UPDATE destinations SET removed_at = ?2, disabled_at = ?2 WHERE id = ?1').bind(id, now),
			]);
			return { removed: row?.name ?? 'The app' };
		} catch (err) {
			console.error('remove destination failed', err);
			return fail(503, {
				errors: { form: 'Could not remove the app. Nothing was changed; try again.' },
				values: null,
				edit: null,
			});
		}
	},
};
