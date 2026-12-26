import type { RelayApi, ReplayFilter } from '@relay/shared';
import { WorkerEntrypoint } from 'cloudflare:workers';
import { kick, sweep } from './destination';
import { text } from './http';
import { ingest } from './ingest';
import { previewReplay, replay } from './replay';

export { Destination } from './destination';

const INGEST_PATH = /^\/in\/([A-Za-z0-9_-]{8,64})\/?$/;

/**
 * Decision (product): ingest allows any origin so the playground can send a 100-event burst from the
 * browser (a server action would hit the 50-subrequest cap). The token is the only secret either way.
 */
const CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'POST',
	'access-control-allow-headers': '*',
	'access-control-max-age': '86400',
};

function withCors(res: Response): Response {
	const out = new Response(res.body, res);
	for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
	return out;
}

/** Private RPC for the web app over a service binding; not reachable from the internet. */
export class Api extends WorkerEntrypoint<Env> implements RelayApi {
	async kick(destinationIds: string[]): Promise<void> {
		await kick(this.env, destinationIds);
	}

	previewReplay(filter: ReplayFilter) {
		return previewReplay(this.env.DB, filter);
	}

	async replay(filter: ReplayFilter): Promise<{ replayed: number }> {
		const { replayed, destinationIds } = await replay(this.env.DB, filter, Date.now());
		await kick(this.env, destinationIds);
		return { replayed };
	}
}

export default {
	async fetch(req, env, ctx) {
		const url = new URL(req.url);
		const match = url.pathname.match(INGEST_PATH);
		if (match) {
			if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
			// Kicks run after the response; if one is lost, the sweeper finds the delivery within a minute.
			return withCors(await ingest(req, env.DB, match[1], { onFanOut: (ids) => ctx.waitUntil(kick(env, ids)) }));
		}
		if (url.pathname === '/health') return text(200, 'ok');
		return text(404, 'Nothing here. Webhooks go to /in/<source token>.');
	},

	async scheduled(_controller, env, ctx) {
		ctx.waitUntil(sweep(env));
	},
} satisfies ExportedHandler<Env>;
