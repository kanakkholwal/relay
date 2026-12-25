import { describe, expect, it } from 'vitest';
import { eventStatus } from './status';

describe('eventStatus', () => {
	it('shows the worst state and how much of the fan-out it covers', () => {
		expect(eventStatus({ total: 2, delivered: 1, retrying: 0, needs: 1 })).toEqual({
			kind: 'needs',
			label: 'Needs you',
			detail: '1 of 2 apps',
		});
		expect(eventStatus({ total: 2, delivered: 0, retrying: 2, needs: 0 }).detail).toBeNull();
	});

	it('says plainly when nothing was subscribed', () => {
		expect(eventStatus({ total: 0, delivered: 0, retrying: 0, needs: 0 }).kind).toBe('none');
	});
});
