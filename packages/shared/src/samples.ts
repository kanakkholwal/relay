import type { SourceKind } from './sources';

export interface Sample {
	headers: Record<string, string>;
	body: string;
}

export const SAMPLE_TYPES: Record<Exclude<SourceKind, 'generic'>, string[]> = {
	stripe: ['payment_intent.succeeded', 'charge.refunded', 'invoice.payment_failed'],
	shopify: ['orders/create', 'orders/updated', 'orders/fulfilled'],
	github: ['push', 'deployment_status'],
};

const FIRST = ['Asha', 'Bruno', 'Chiara', 'Dev', 'Elif', 'Femi', 'Greta', 'Hiro', 'Ines', 'Jonas', 'Kofi', 'Lena'];
const LAST = ['Okafor', 'Lindqvist', 'Moreau', 'Rao', 'Silva', 'Tanaka', 'Novak', 'Haddad', 'Berg', 'Costa'];
const ITEMS = ['Linen apron', 'Stoneware mug', 'Beeswax wrap set', 'Walnut board', 'Enamel kettle', 'Wool throw'];

const pick = <T>(xs: T[], r: () => number) => xs[Math.floor(r() * xs.length)];
const hex = (n: number, r: () => number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join('');
const alnum = (n: number, r: () => number) =>
	Array.from(
		{ length: n },
		() => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[Math.floor(r() * 56)],
	).join('');

function customer(r: () => number) {
	const first = pick(FIRST, r);
	const last = pick(LAST, r);
	return { first, last, email: `${first}.${last}${Math.floor(r() * 90 + 10)}@example.com`.toLowerCase() };
}

function stripe(type: string, now: number, r: () => number): Sample {
	const c = customer(r);
	const amount = Math.floor(r() * 180 + 12) * 100;
	const created = Math.floor(now / 1000);
	const object =
		type === 'invoice.payment_failed'
			? { id: `in_${alnum(24, r)}`, object: 'invoice', customer_email: c.email, amount_due: amount, attempt_count: 2 }
			: {
					id: type === 'charge.refunded' ? `ch_${alnum(24, r)}` : `pi_${alnum(24, r)}`,
					object: type === 'charge.refunded' ? 'charge' : 'payment_intent',
					amount,
					currency: 'eur',
					status: 'succeeded',
					receipt_email: c.email,
					metadata: { order_id: String(Math.floor(r() * 9000 + 1000)) },
				};
	const body = JSON.stringify({
		id: `evt_${alnum(24, r)}`,
		object: 'event',
		api_version: '2025-03-31.basil',
		created,
		type,
		livemode: false,
		data: { object },
	});
	// Made-up signature: the shape Stripe sends, not a valid HMAC.
	return { headers: { 'content-type': 'application/json', 'stripe-signature': `t=${created},v1=${hex(64, r)}` }, body };
}

function shopify(topic: string, now: number, r: () => number): Sample {
	const c = customer(r);
	const id = Math.floor(r() * 9e12 + 1e12);
	const qty = Math.floor(r() * 3) + 1;
	const price = (Math.floor(r() * 60) + 9).toFixed(2);
	const body = JSON.stringify({
		id,
		name: `#${Math.floor(r() * 9000 + 1000)}`,
		email: c.email,
		created_at: new Date(now).toISOString(),
		financial_status: 'paid',
		fulfillment_status: topic === 'orders/fulfilled' ? 'fulfilled' : null,
		currency: 'EUR',
		total_price: (Number(price) * qty).toFixed(2),
		customer: { first_name: c.first, last_name: c.last, email: c.email },
		line_items: [{ title: pick(ITEMS, r), quantity: qty, price }],
	});
	return {
		headers: {
			'content-type': 'application/json',
			'x-shopify-topic': topic,
			'x-shopify-shop-domain': 'fern-and-fig.myshopify.com',
			'x-shopify-webhook-id': crypto.randomUUID(),
			'x-shopify-hmac-sha256': btoa(hex(32, r)),
			'x-shopify-api-version': '2025-10',
			'x-shopify-triggered-at': new Date(now).toISOString(),
		},
		body,
	};
}

function github(event: string, now: number, r: () => number): Sample {
	const sha = hex(40, r);
	const repo = { full_name: 'fern-and-fig/storefront', default_branch: 'main' };
	const body =
		event === 'push'
			? {
					ref: 'refs/heads/main',
					after: sha,
					repository: repo,
					pusher: { name: 'riya' },
					head_commit: { id: sha, message: 'Fix tax rounding on refunds', timestamp: new Date(now).toISOString() },
				}
			: {
					action: 'created',
					deployment_status: { state: 'success', environment: 'production' },
					deployment: { sha, ref: 'main' },
					repository: repo,
				};
	return {
		headers: {
			'content-type': 'application/json',
			'x-github-event': event,
			'x-github-delivery': crypto.randomUUID(),
			'x-hub-signature-256': `sha256=${hex(64, r)}`,
			'user-agent': 'GitHub-Hookshot/8f2c1a4',
		},
		body: JSON.stringify(body),
	};
}

/** A realistic made-up webhook in the sender's own header and body shape. */
export function sample(kind: Exclude<SourceKind, 'generic'>, type: string, now = Date.now(), r = Math.random): Sample {
	if (kind === 'stripe') return stripe(type, now, r);
	if (kind === 'shopify') return shopify(type, now, r);
	return github(type, now, r);
}
