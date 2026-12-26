export type SourceKind = 'stripe' | 'shopify' | 'github' | 'generic';

export interface Classified {
	eventType: string;
	/** The sender's own id for this event, stable across its retries. */
	dedupeKey: string | null;
	/** Who the event is about (email or customer id), for counting customers an outage touched. */
	customer: string | null;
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
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);

function stripeCustomer(json: Record<string, unknown> | null): string | null {
	const o = obj(obj(json?.data)?.object);
	return str(o?.receipt_email) ?? str(o?.customer_email) ?? str(obj(o?.billing_details)?.email) ?? str(o?.customer);
}

/** Dedupe keys per sender docs: Stripe body `id`, `X-Shopify-Webhook-Id`, `X-GitHub-Delivery`. */
export function classify(kind: SourceKind, headers: Headers, body: string): Classified {
	const json = parseJson(body);
	switch (kind) {
		case 'stripe':
			return { eventType: str(json?.type) ?? 'unknown', dedupeKey: str(json?.id), customer: stripeCustomer(json) };
		case 'shopify':
			return {
				eventType: headers.get('x-shopify-topic') ?? 'unknown',
				dedupeKey: headers.get('x-shopify-webhook-id'),
				customer: str(json?.email) ?? str(obj(json?.customer)?.email) ?? str(json?.contact_email),
			};
		case 'github': {
			const event = headers.get('x-github-event') ?? 'unknown';
			const action = str(json?.action);
			return {
				eventType: action ? `${event}.${action}` : event,
				dedupeKey: headers.get('x-github-delivery'),
				customer: null,
			};
		}
		default:
			return {
				eventType: str(json?.type) ?? headers.get('x-event-type') ?? 'unknown',
				dedupeKey: headers.get('webhook-id') ?? headers.get('idempotency-key'),
				customer: str(json?.email) ?? str(obj(json?.customer)?.email),
			};
	}
}
