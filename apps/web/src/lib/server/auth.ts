import { env } from 'cloudflare:workers';

export const SESSION_COOKIE = 'relay_session';

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The session cookie value: an HMAC of a fixed label keyed by the demo password, so changing the password logs everyone out. */
export async function sessionValue(): Promise<string | null> {
	const password = env.DEMO_PASSWORD;
	if (!password) return null;
	const key = await crypto.subtle.importKey(
		'raw',
		new TextEncoder().encode(password),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('relay-demo-session')));
}

export const passwordMatches = (attempt: string) => !!env.DEMO_PASSWORD && attempt === env.DEMO_PASSWORD;
