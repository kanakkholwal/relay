import { fail } from '@sveltejs/kit';
import { db, read } from '#lib/server/db.js';
import { incidents, needsGroups } from '#lib/server/overview.js';
import { relay } from '#lib/server/rpc.js';
import type { Actions, PageServerLoad } from './$types';

const WEEK = 7 * 86_400_000;

export const load: PageServerLoad = async ({ locals }) => {
	const d1 = db();
	const now = Date.now();
	const [incidentRows, needs, stats, wiring] = await read('the overview', () =>
		Promise.all([
			incidents(d1, now - WEEK, now),
			needsGroups(d1),
			d1
				.prepare(
					`SELECT (SELECT COUNT(*) FROM events WHERE received_at > ?1) AS events,
					   (SELECT COUNT(*) FROM deliveries WHERE state = 'delivered' AND delivered_at > ?1) AS delivered,
					   (SELECT COUNT(*) FROM deliveries WHERE state IN ('pending', 'retrying', 'delivering')) AS in_flight,
					   (SELECT COUNT(*) FROM destinations WHERE disabled_at IS NULL AND removed_at IS NULL) AS apps,
					   (SELECT COUNT(*) FROM events) AS ever`,
				)
				.bind(now - 86_400_000)
				.first<{ events: number; delivered: number; in_flight: number; apps: number; ever: number }>(),
			d1.batch([
				d1.prepare(`SELECT name FROM sources WHERE kind != 'generic' ORDER BY created_at`),
				d1.prepare('SELECT name FROM destinations WHERE removed_at IS NULL ORDER BY created_at'),
			]),
		]),
	);
	return {
		incidents: incidentRows.results,
		needs: needs.results,
		senders: (wiring[0].results as { name: string }[]).map((r) => r.name),
		apps: (wiring[1].results as { name: string }[]).map((r) => r.name),
		stats: stats ?? { events: 0, delivered: 0, in_flight: 0, apps: 0, ever: 0 },
		now,
		tz: locals.tz,
	};
};

export const actions: Actions = {
	replay: async ({ request }) => {
		const destinationId = String((await request.formData()).get('destination_id') ?? '');
		try {
			const { replayed } = await relay().replay({ destinationId, states: ['needs_attention'] });
			return { replayed };
		} catch (err) {
			console.error('replay failed', err);
			return fail(503, { error: 'Could not start the replay. Nothing was changed; try again.' });
		}
	},
};
