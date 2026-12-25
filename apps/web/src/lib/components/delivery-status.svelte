<script lang="ts">
import StatusIcon from '#lib/components/status-icon.svelte';
import { type DeliveryCounts, eventStatus, TONE } from '#lib/status.js';

let { counts }: { counts: DeliveryCounts } = $props();
const status = $derived(eventStatus(counts));
</script>

<span class="inline-flex items-center gap-1.5 whitespace-nowrap {TONE[status.kind]}">
	<StatusIcon kind={status.kind} />
	<span class={status.kind === 'needs' ? 'font-medium' : ''}>{status.label}</span>
	{#if status.detail}
		<span class="text-muted-foreground">· {status.detail}</span>
	{/if}
</span>
