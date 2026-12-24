export type SourceKind = 'stripe' | 'shopify' | 'github' | 'generic';

export interface Classified {
	eventType: string;
	/** The sender's own id for this event, stable across its retries. */
	dedupeKey: string | null;
}

function parseJson(body: string): Record<string, unknown> | null {
	try {
		const v = JSON.parse(body);
		return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
	} catch {
		return null;
	}
}

const str = (v: unknown) => (typeof v === 'string' && v.length > 0 ? v : null);

/** Dedupe keys per sender docs: Stripe body `id`, `X-Shopify-Webhook-Id`, `X-GitHub-Delivery`. */
export function classify(kind: SourceKind, headers: Headers, body: string): Classified {
	const json = parseJson(body);
	switch (kind) {
		case 'stripe':
			return { eventType: str(json?.type) ?? 'unknown', dedupeKey: str(json?.id) };
		case 'shopify':
			return {
				eventType: headers.get('x-shopify-topic') ?? 'unknown',
				dedupeKey: headers.get('x-shopify-webhook-id'),
			};
		case 'github': {
			const event = headers.get('x-github-event') ?? 'unknown';
			const action = str(json?.action);
			return {
				eventType: action ? `${event}.${action}` : event,
				dedupeKey: headers.get('x-github-delivery'),
			};
		}
		default:
			return {
				eventType: str(json?.type) ?? headers.get('x-event-type') ?? 'unknown',
				dedupeKey: headers.get('webhook-id') ?? headers.get('idempotency-key'),
			};
	}
}
