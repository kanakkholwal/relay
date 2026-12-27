import { describe, expect, it } from 'vitest';
import { dayLabel, timeOfDay } from './format';

const now = Date.UTC(2026, 11, 27, 10, 0, 0);

describe('dayLabel', () => {
	it('names today and yesterday in the viewer zone', () => {
		expect(dayLabel(Date.UTC(2026, 11, 27, 1, 0), 'UTC', now)).toBe('Today');
		expect(dayLabel(Date.UTC(2026, 11, 26, 23, 0), 'UTC', now)).toBe('Yesterday');
		// 23:00 UTC on the 26th is already the 27th in Kolkata.
		expect(dayLabel(Date.UTC(2026, 11, 26, 23, 0), 'Asia/Kolkata', now)).toBe('Today');
	});

	it('adds the year only outside the current one', () => {
		expect(dayLabel(Date.UTC(2026, 11, 24, 12, 0), 'UTC', now)).toBe('24 Dec');
		expect(dayLabel(Date.UTC(2025, 11, 24, 12, 0), 'UTC', now)).toBe('24 Dec 2025');
	});
});

describe('timeOfDay', () => {
	it('shows 24-hour time with seconds', () => {
		expect(timeOfDay(Date.UTC(2026, 11, 27, 18, 5, 9), 'UTC')).toBe('18:05:09');
	});
});
