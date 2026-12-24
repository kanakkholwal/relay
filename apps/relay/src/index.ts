import { text } from './http';
import { ingest } from './ingest';

const INGEST_PATH = /^\/in\/([A-Za-z0-9_-]{8,64})\/?$/;

export default {
	async fetch(req, env) {
		const url = new URL(req.url);
		const match = url.pathname.match(INGEST_PATH);
		if (match) return ingest(req, env.DB, match[1]);
		if (url.pathname === '/health') return text(200, 'ok');
		return text(404, 'Nothing here. Webhooks go to /in/<source token>.');
	},
} satisfies ExportedHandler<Env>;
