import { describe, expect, it } from 'vitest';
import { deliveryStatus, destinationHealth, eventStatus } from './status';

describe('eventStatus', () => {
	it('shows the worst state and how much of the fan-out it covers', () => {
		expect(eventStatus({ total: 2, delivered: 1, retrying: 0, needs: 1, held: 0 })).toEqual({
			kind: 'needs',
			label: 'Needs you',
			detail: '1 of 2 apps',
		});
		expect(eventStatus({ total: 2, delivered: 0, retrying: 2, needs: 0, held: 0 }).detail).toBeNull();
	});

	it('calls deliveries waiting on a down app held, not failing', () => {
		expect(eventStatus({ total: 1, delivered: 0, retrying: 1, needs: 0, held: 1 })).toEqual({
			kind: 'retrying',
			label: 'Held',
			detail: 'app not responding',
		});
	});

	it('says plainly when nothing was subscribed', () => {
		expect(eventStatus({ total: 0, delivered: 0, retrying: 0, needs: 0, held: 0 }).kind).toBe('none');
	});
});

describe('destinationHealth', () => {
	const base = { needs: 0, retrying: 0, sending: 0, disabled_at: null, circuit: 'closed', failing_since: null };
	it('puts an open circuit ahead of counts and says how much is held', () => {
		expect(
			destinationHealth({ ...base, circuit: 'open', retrying: 40, sending: 7, needs: 2, failing_since: 5 }),
		).toEqual({
			kind: 'retrying',
			label: 'Not responding, holding 47',
			since: 5,
		});
	});
});

describe('deliveryStatus', () => {
	it('calls waiting on an open circuit held, not retrying', () => {
		expect(deliveryStatus({ state: 'retrying', circuit: 'open', disabled_at: null }).label).toBe(
			'Held · app not responding',
		);
		expect(deliveryStatus({ state: 'retrying', circuit: 'closed', disabled_at: null }).label).toBe('Retrying');
		expect(deliveryStatus({ state: 'needs_attention', circuit: 'closed', disabled_at: null }).kind).toBe('needs');
	});
});
