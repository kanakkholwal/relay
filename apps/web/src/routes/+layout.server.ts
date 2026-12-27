import { db } from '#lib/server/db.js';
import { alerts } from '#lib/server/overview.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ url, locals }) => {
	if (url.pathname === '/login') return { alerts: null, tz: locals.tz, theme: locals.theme };
	// The band is a convenience on every page; a failed read must not take the page down with it.
	const band = await alerts(db()).catch((err) => {
		console.error('alerts read failed', err);
		return null;
	});
	return { alerts: band, tz: locals.tz, theme: locals.theme };
};
