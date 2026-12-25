<script lang="ts">
import { CopyButton } from '#lib/components/ui/copy-button/index.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '#lib/components/ui/table/index.js';
import DeliveryStatus from '#lib/components/delivery-status.svelte';
import { ago, bytes, clock, count } from '#lib/format.js';
import type { PageProps } from './$types';

let { data }: PageProps = $props();

const ingestUrl = (token: string) => `${data.relayUrl}/in/${token}`;
const iso = (ms: number) => new Date(ms).toISOString();
</script>

<svelte:head><title>Events · Relay</title></svelte:head>

<div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
	<h1 class="text-xl font-semibold tracking-tight">Events</h1>
	<p class="text-muted-foreground">
		<span class="num text-foreground">{count(data.today)}</span> received in the last 24 hours
	</p>
</div>

{#if data.events.length === 0 && !data.paged}
	<section class="mt-8 max-w-2xl" aria-labelledby="empty-title">
		<h2 id="empty-title" class="text-base font-semibold">No events yet</h2>
		{#if data.sources.length > 0}
			<p class="mt-1 text-muted-foreground">
				Point a sender's webhook at one of these URLs. Each event shows up here as soon as it is stored.
			</p>
			<ul class="mt-4 divide-y divide-border rounded-md bg-card">
				{#each data.sources as source (source.id)}
					<li class="flex items-center gap-3 px-3 py-2">
						<span class="w-20 shrink-0 font-medium">{source.name}</span>
						<code class="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground"
							>{ingestUrl(source.token)}</code
						>
						<CopyButton text={ingestUrl(source.token)} label="Copy URL" />
					</li>
				{/each}
			</ul>
		{:else}
			<p class="mt-1 text-muted-foreground">
				There are no sources to receive events. Apply the demo seed migration (see README) to create Stripe, Shopify and
				GitHub sources.
			</p>
		{/if}
	</section>
{:else}
	<!-- Desktop: a dense table. Phone: two-line rows, per the locked Night shift spec. -->
	<div class="mt-4 hidden sm:block">
		<Table density="compact">
			<TableHeader>
				<TableRow>
					<TableHead class="w-28">Received</TableHead>
					<TableHead class="w-24">Source</TableHead>
					<TableHead>Type</TableHead>
					<TableHead class="w-64">Delivery</TableHead>
					<TableHead class="w-20 text-right">Size</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{#each data.events as event (event.id)}
					<TableRow>
						<TableCell
							><time datetime={iso(event.received_at)} title={ago(event.received_at, data.now)}
								>{clock(event.received_at, data.tz, data.now)}</time
							></TableCell
						>
						<TableCell>{event.source_name}</TableCell>
						<TableCell class="font-mono text-[13px]">{event.event_type}</TableCell>
						<TableCell><DeliveryStatus counts={event} /></TableCell>
						<TableCell class="text-right text-muted-foreground">{bytes(event.body_bytes)}</TableCell>
					</TableRow>
				{/each}
			</TableBody>
		</Table>
	</div>

	<ul class="mt-4 divide-y divide-border sm:hidden">
		{#each data.events as event (event.id)}
			<li class="flex min-h-11 flex-col justify-center py-2">
				<div class="flex items-baseline justify-between gap-3">
					<span class="truncate font-mono text-[13px]">{event.event_type}</span>
					<time class="shrink-0 text-muted-foreground" datetime={iso(event.received_at)}
						>{clock(event.received_at, data.tz, data.now)}</time
					>
				</div>
				<div class="flex items-baseline justify-between gap-3 text-[13px]">
					<span class="text-muted-foreground">{event.source_name}</span>
					<DeliveryStatus counts={event} />
				</div>
			</li>
		{/each}
	</ul>

	{#if data.events.length === 0}
		<p class="mt-6 text-muted-foreground">No older events.</p>
	{/if}

	<nav class="mt-4 flex gap-4" aria-label="Pages">
		{#if data.paged}
			<a href="/events" class="text-primary hover:underline">Newest</a>
		{/if}
		{#if data.older}
			<a href="/events?before={data.older}" class="text-primary hover:underline">Older events</a>
		{/if}
	</nav>
{/if}
