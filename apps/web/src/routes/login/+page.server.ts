import { fail, redirect } from '@sveltejs/kit';
import { passwordMatches, SESSION_COOKIE, sessionValue } from '#lib/server/auth.js';
import type { Actions } from './$types';

// Only same-site paths, so the login form cannot be used to bounce someone to another site.
const safeNext = (next: string | null) => (next?.startsWith('/') && !next.startsWith('//') ? next : '/events');

export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const password = String((await request.formData()).get('password') ?? '');
		if (!passwordMatches(password)) return fail(401, { wrong: true });
		cookies.set(SESSION_COOKIE, (await sessionValue()) as string, {
			path: '/',
			httpOnly: true,
			secure: true,
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 30,
		});
		redirect(303, safeNext(url.searchParams.get('next')));
	},
};
