import { describe, expect, it } from 'vitest';
import { classify } from './sources';
import { ulid } from './ulid';

describe('classify', () => {
	it('reads Stripe type and id from the body', () => {
		const r = classify('stripe', new Headers(), JSON.stringify({ id: 'evt_1', type: 'payment_intent.succeeded' }));
		expect(r).toEqual({ eventType: 'payment_intent.succeeded', dedupeKey: 'evt_1' });
	});

	it('reads Shopify topic and webhook id from headers', () => {
		const h = new Headers({ 'X-Shopify-Topic': 'orders/create', 'X-Shopify-Webhook-Id': 'w-1' });
		expect(classify('shopify', h, '{}')).toEqual({ eventType: 'orders/create', dedupeKey: 'w-1' });
	});

	it('joins GitHub event and action', () => {
		const h = new Headers({ 'X-GitHub-Event': 'deployment_status', 'X-GitHub-Delivery': 'g-1' });
		expect(classify('github', h, '{"action":"created"}')).toEqual({
			eventType: 'deployment_status.created',
			dedupeKey: 'g-1',
		});
	});

	it('survives a body that is not JSON', () => {
		expect(classify('stripe', new Headers(), 'not json')).toEqual({ eventType: 'unknown', dedupeKey: null });
	});
});

describe('ulid', () => {
	it('sorts by time', () => {
		expect(ulid(1000) < ulid(2000)).toBe(true);
		expect(ulid()).toHaveLength(26);
	});
});
