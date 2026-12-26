export type ReplayState = 'needs_attention' | 'retrying' | 'delivered';

export interface BulkReplayFilter {
	destinationId: string;
	states: ReplayState[];
	sourceId?: string | null;
	eventType?: string | null;
	from?: number | null;
	to?: number | null;
}

/** Which deliveries to send again: an explicit list, or a filter for bulk replay. */
export type ReplayFilter = { deliveryIds: string[] } | BulkReplayFilter;

export interface ReplayPreview {
	count: number;
	/** Matches on a destination disabled after 410; replay skips them until it is re-enabled. */
	disabled: number;
	customers: number;
	oldest: number | null;
	newest: number | null;
}

/** The relay's `Api` entrypoint, called by the web app over a private service binding. */
export interface RelayApi {
	kick(destinationIds: string[]): Promise<void>;
	previewReplay(filter: ReplayFilter): Promise<ReplayPreview>;
	replay(filter: ReplayFilter): Promise<{ replayed: number }>;
}

export const MOCK_MODES = ['ok', 'error', 'slow', 'timeout', 'flaky', 'down', 'gone'] as const;
export type MockMode = (typeof MOCK_MODES)[number];

export interface ReceivedRow {
	id: number;
	received_at: number;
	webhook_id: string | null;
	attempt: number | null;
	mode: MockMode;
	status: number;
	/** Requests this receiver got with the same webhook-id. Above 1 means a redelivery. */
	copies: number;
}

export interface ReceiverState {
	id: string;
	name: string;
	mode: MockMode;
	flaky_percent: number;
	total: number;
	unique_events: number;
	recent: ReceivedRow[];
}

/** The mock's `Control` entrypoint: playground modes and logs. */
export interface MockControl {
	receivers(): Promise<ReceiverState[]>;
	setMode(id: string, mode: MockMode, flakyPercent?: number): Promise<void>;
	clear(): Promise<void>;
}
