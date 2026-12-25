<script lang="ts">
import type { StatusKind } from '#lib/status.js';

let { kind }: { kind: StatusKind } = $props();

const glyph: Record<StatusKind, string> = {
	needs: 'M8 4.75v3.5M8 10.75v.5',
	retrying: 'M11.5 5.5A4 4 0 1 0 12 8M11.75 3.5v2.25H9.5',
	delivering: 'M8 5.5V8l1.75 1.25',
	delivered: 'm5.25 8.25 1.9 1.9 3.6-3.9',
	none: 'M5.5 8h5',
};
</script>

<svg viewBox="0 0 16 16" fill="none" aria-hidden="true" class="size-4 shrink-0">
	{#if kind !== 'retrying'}
		<circle cx="8" cy="8" r="6.25" stroke="currentColor" stroke-width="1.25" opacity={kind === 'needs' ? 1 : 0.6} />
	{/if}
	<path d={glyph[kind]} stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
</svg>
