import { kick, sweep } from './destination';
import { text } from './http';
import { ingest } from './ingest';

export { Destination } from './destination';

const INGEST_PATH = /^\/in\/([A-Za-z0-9_-]{8,64})\/?$/;

export default {
	async fetch(req, env, ctx) {
		const url = new URL(req.url);
		const match = url.pathname.match(INGEST_PATH);
		if (match) {
			// Kicks run after the response; if one is lost, the sweeper finds the delivery within a minute.
			return ingest(req, env.DB, match[1], { onFanOut: (ids) => ctx.waitUntil(kick(env, ids)) });
		}
		if (url.pathname === '/health') return text(200, 'ok');
		return text(404, 'Nothing here. Webhooks go to /in/<source token>.');
	},

	async scheduled(_controller, env, ctx) {
		ctx.waitUntil(sweep(env));
	},
} satisfies ExportedHandler<Env>;
