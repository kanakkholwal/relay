import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE, sessionValue } from '#lib/server/auth.js';

const PUBLIC = new Set(['/login']);

function validZone(tz: string | undefined): string {
	if (!tz) return 'UTC';
	try {
		new Intl.DateTimeFormat('en', { timeZone: tz });
		return tz;
	} catch {
		return 'UTC';
	}
}

/**
 * Decision (product): one shared demo password guards the UI (user's pick). Ingest and the mock
 * receivers are separate Workers and stay public, since senders cannot log in.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.tz = validZone(event.cookies.get('tz'));
	const saved = event.cookies.get('theme');
	event.locals.theme = saved === 'light' || saved === 'dark' ? saved : null;
	if (!PUBLIC.has(event.url.pathname)) {
		const expected = await sessionValue();
		if (!expected || event.cookies.get(SESSION_COOKIE) !== expected) {
			const next = event.url.pathname + event.url.search;
			redirect(303, `/login${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`);
		}
	}
	const theme = event.locals.theme === 'dark' ? 'dark' : '';
	return resolve(event, { transformPageChunk: ({ html }) => html.replace('%relay.theme%', theme) });
};
