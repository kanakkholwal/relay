const encoder = new TextEncoder();

function fromBase64(s: string): Uint8Array {
	return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

function toBase64(bytes: ArrayBuffer): string {
	return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

/**
 * Standard Webhooks signature: base64 HMAC-SHA256 of `${id}.${timestamp}.` + payload bytes,
 * keyed by the base64 part of the `whsec_` secret. https://www.standardwebhooks.com/
 */
export async function sign(secret: string, id: string, timestamp: number, payload: Uint8Array): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		fromBase64(secret.replace(/^whsec_/, '')),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);
	const prefix = encoder.encode(`${id}.${timestamp}.`);
	const content = new Uint8Array(prefix.byteLength + payload.byteLength);
	content.set(prefix);
	content.set(payload, prefix.byteLength);
	return `v1,${toBase64(await crypto.subtle.sign('HMAC', key, content))}`;
}
