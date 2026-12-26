export interface DeliveryCounts {
	total: number;
	delivered: number;
	retrying: number;
	needs: number;
	/** Waiting on a destination whose circuit is open: not failing on their own, just held. */
	held: number;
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
	if (c.held > 0) return { kind: 'retrying', label: 'Held', detail: part(c.held) ?? 'app not responding' };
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
	circuit: string;
	failing_since: number | null;
}): { kind: StatusKind; label: string; since: number | null } {
	if (d.disabled_at !== null) return { kind: 'needs', label: 'Disabled after HTTP 410', since: d.disabled_at };
	if (d.circuit === 'open') {
		const held = d.retrying + d.sending;
		return { kind: 'retrying', label: `Not responding, holding ${held}`, since: d.failing_since };
	}
	if (d.needs > 0) return { kind: 'needs', label: `${d.needs} need${d.needs === 1 ? 's' : ''} you`, since: null };
	if (d.retrying > 0) return { kind: 'retrying', label: `Retrying ${d.retrying}`, since: d.failing_since };
	if (d.sending > 0) return { kind: 'delivering', label: `Sending ${d.sending}`, since: null };
	return { kind: 'delivered', label: 'Healthy', since: null };
}

/** One delivery's state in words. An open circuit reads "Held": the event is not failing on its own. */
export function deliveryStatus(d: { state: string; circuit: string; disabled_at: number | null }): {
	kind: StatusKind;
	label: string;
} {
	switch (d.state) {
		case 'delivered':
			return { kind: 'delivered', label: 'Delivered' };
		case 'needs_attention':
			return { kind: 'needs', label: 'Needs you' };
		case 'delivering':
			return { kind: 'delivering', label: 'Sending now' };
		case 'retrying':
		case 'pending':
			if (d.circuit === 'open') return { kind: 'retrying', label: 'Held · app not responding' };
			return d.state === 'pending' ? { kind: 'delivering', label: 'Queued' } : { kind: 'retrying', label: 'Retrying' };
		default:
			return { kind: 'none', label: d.state };
	}
}

export const TRIGGER_LABEL: Record<string, string> = {
	auto: 'Automatic',
	probe: 'Health check',
	replay: 'Replay',
	bulk_replay: 'Bulk replay',
};
