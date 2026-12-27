import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';

export interface EventRow {
	id: string;
	received_at: number;
	event_type: string;
	customer: string | null;
	body_bytes: number;
	source_name: string;
	source_kind: string;
	total: number;
	delivered: number;
	retrying: number;
	needs: number;
	held: number;
}

export interface SourceRow {
	id: string;
	name: string;
	kind: string;
	token: string;
}

// Decision (code): adapter-cloudflare 10 no longer passes `platform`; bindings come from `cloudflare:workers`.
export function db(): D1Database {
	if (!env.DB) error(500, 'The app is running without its database binding (DB). Check cloudflare.config.ts.');
	return env.DB;
}

export const relayUrl = () => env.RELAY_URL;

/** Wraps a read so a D1 outage becomes a plain 503 page instead of a stack trace. */
export async function read<T>(what: string, run: () => Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (err) {
		console.error(`read failed: ${what}`, err);
		error(503, `Could not load ${what} from the database. Refresh to try again.`);
	}
}
