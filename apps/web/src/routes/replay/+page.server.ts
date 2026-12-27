import type { BulkReplayFilter, ReplayPreview, ReplayState } from '@relay/shared';
import { fail } from '@sveltejs/kit';
import { db, read } from '#lib/server/db.js';
import { relay } from '#lib/server/rpc.js';
import type { Actions, PageServerLoad } from './$types';

const STATES: ReplayState[] = ['needs_attention', 'retrying', 'delivered'];
const RANGES: Record<string, number> = { hour: 3_600_000, day: 86_400_000, week: 7 * 86_400_000 };

/** Reads the filter from query or form fields; the same shape drives the preview and the replay. */
function parse(get: (k: string) => string | null, now: number): BulkReplayFilter | null {
	const destinationId = get('destination');
	if (!destinationId) return null;
	const states = (get('states') ?? 'needs_attention')
		.split(',')
		.filter((s): s is ReplayState => STATES.includes(s as ReplayState));
	const range = get('range');
	const num = (k: string) => (get(k) && Number.isFinite(Number(get(k))) ? Number(get(k)) : null);
	return {
		destinationId,
		states: states.length ? states : ['needs_attention'],
		sourceId: get('source') || null,
		eventType: get('type') || null,
		from: range && RANGES[range] ? now - RANGES[range] : num('from'),
		to: range && RANGES[range] ? null : num('to'),
	};
}

export const load: PageServerLoad = async ({ url, locals }) => {
	const d1 = db();
	const now = Date.now();
	const [destinations, sources, types] = await read('replay options', () =>
		Promise.all([
			d1
				.prepare(
					`SELECT d.id, d.name, d.disabled_at, d.max_concurrency,
					   (SELECT COUNT(*) FROM deliveries x WHERE x.destination_id = d.id AND x.state = 'needs_attention') AS needs
					 FROM destinations d WHERE d.removed_at IS NULL ORDER BY needs DESC, d.created_at`,
				)
				.all<{ id: string; name: string; disabled_at: number | null; max_concurrency: number; needs: number }>(),
			d1.prepare('SELECT id, name FROM sources ORDER BY created_at').all<{ id: string; name: string }>(),
			d1.prepare('SELECT DISTINCT event_type FROM events ORDER BY event_type LIMIT 200').all<{ event_type: string }>(),
		]),
	);
	// With no app picked, open on the one with the most deliveries waiting on Riya.
	const fallback = destinations.results.find((d) => d.needs > 0 && d.disabled_at === null)?.id ?? null;
	const filter = parse((k) => url.searchParams.get(k) ?? (k === 'destination' ? fallback : null), now);
	let preview: ReplayPreview | null = null;
	let previewError: string | null = null;
	if (filter) {
		// Decision (code): try/await, not .catch(): a service-binding RpcPromise treats .catch as a remote method.
		try {
			preview = await relay().previewReplay(filter);
		} catch (err) {
			console.error('replay preview failed', err);
			previewError = 'Could not count the matching events. Change a filter to try again.';
		}
	}
	return {
		filter,
		range: RANGES[url.searchParams.get('range') ?? ''] ? url.searchParams.get('range') : null,
		preview,
		previewError,
		destinations: destinations.results,
		sources: sources.results,
		types: types.results.map((t) => t.event_type),
		now,
		tz: locals.tz,
	};
};

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const filter = parse((k) => (form.get(k) as string | null) ?? null, Date.now());
		if (!filter) return fail(400, { error: 'Pick the app to replay to.' });
		try {
			return { replayed: (await relay().replay(filter)).replayed };
		} catch (err) {
			console.error('bulk replay failed', err);
			return fail(503, { error: 'Could not start the replay. Nothing was changed; try again.' });
		}
	},
};
