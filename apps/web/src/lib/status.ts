export interface DeliveryCounts {
	total: number;
	delivered: number;
	retrying: number;
	needs: number;
}

export type StatusKind = 'needs' | 'retrying' | 'delivering' | 'delivered' | 'none';

// Colour only marks trouble, and always comes with a word and an icon.
export const TONE: Record<StatusKind, string> = {
	needs: 'text-destructive-strong',
	retrying: 'text-warning-strong',
	delivering: 'text-muted-foreground',
	delivered: 'text-foreground',
	none: 'text-muted-foreground',
};

/**
 * One status per event across all its destinations, worst first: the row says what needs Riya,
 * and "1 of 2" says how much of the fan-out it covers.
 */
export function eventStatus(c: DeliveryCounts): { kind: StatusKind; label: string; detail: string | null } {
	const part = (n: number) => (c.total > 1 && n < c.total ? `${n} of ${c.total} apps` : null);
	if (c.total === 0) return { kind: 'none', label: 'Not sent', detail: 'no destination subscribed' };
	if (c.needs > 0) return { kind: 'needs', label: 'Needs you', detail: part(c.needs) };
	if (c.retrying > 0) return { kind: 'retrying', label: 'Retrying', detail: part(c.retrying) };
	if (c.delivered === c.total) return { kind: 'delivered', label: 'Delivered', detail: null };
	return { kind: 'delivering', label: 'Sending', detail: part(c.total - c.delivered) };
}

/** A destination's health in words, worst first. Counts are deliveries waiting in that state. */
export function destinationHealth(d: {
	needs: number;
	retrying: number;
	sending: number;
	disabled_at: number | null;
}): {
	kind: StatusKind;
	label: string;
} {
	if (d.disabled_at !== null) return { kind: 'needs', label: 'Disabled' };
	if (d.needs > 0) return { kind: 'needs', label: `${d.needs} need${d.needs === 1 ? 's' : ''} you` };
	if (d.retrying > 0) return { kind: 'retrying', label: `Retrying ${d.retrying}` };
	if (d.sending > 0) return { kind: 'delivering', label: `Sending ${d.sending}` };
	return { kind: 'delivered', label: 'Healthy' };
}
