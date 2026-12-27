<script lang="ts">
import { enhance } from '$app/forms';
import StatusIcon from '#lib/components/status-icon.svelte';
import { Alert, AlertDescription } from '#lib/components/ui/alert/index.js';
import { Button } from '#lib/components/ui/button/index.js';
import { clock, count, duration, plural } from '#lib/format.js';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();
let replaying = $state<string | null>(null);

const open = $derived(data.incidents.filter((i) => i.ended_at === null));
const past = $derived(data.incidents.filter((i) => i.ended_at !== null));
const healed = (i: { needs: number; waiting: number }) => i.needs === 0 && i.waiting === 0;
const needsTotal = $derived(data.needs.reduce((n, g) => n + g.count, 0));

// Decision (product): needs-you outranks down. A down app with events held needs nothing from Riya.
const headline = $derived.by(() => {
	const down = open.length
		? `${open.map((i) => i.destination_name).join(' and ')} ${open.length > 1 ? 'are' : 'is'} down.`
		: '';
	if (needsTotal) return `${plural(needsTotal, 'delivery needs', 'deliveries need')} you.${down ? ` ${down}` : ''}`;
	if (down) return `${down} Events are held, not lost.`;
	return 'Nothing needs you.';
});

const replayHref = (destinationId: string, from?: number, to?: number | null) => {
	const q = new URLSearchParams({ destination: destinationId, states: 'needs_attention' });
	if (from) q.set('from', String(from));
	if (to) q.set('to', String(to));
	return `/replay?${q}`;
};
</script>

<svelte:head><title>{needsTotal ? `(${needsTotal}) ` : ''}Overview · Relay</title></svelte:head>

<h1 class="text-xl font-semibold tracking-tight text-balance">{headline}</h1>
<p class="mt-1 text-muted-foreground">
	<span class="num text-foreground">{count(data.stats.events)}</span> events in 24h ·
	<span class="num text-foreground">{count(data.stats.delivered)}</span> delivered to apps ·
	<span class="num text-foreground">{count(data.stats.in_flight)}</span> on the way ·
	{plural(data.stats.apps, 'app')} receiving
</p>
{#if data.senders.length && data.apps.length}
	<p class="mt-1 text-[13px] text-muted-foreground">
		<a
			href="/connections"
			class="inline-flex items-center hover:text-foreground hover:underline pointer-coarse:min-h-[44px]"
			>{data.senders.join(', ')} → {data.apps.join(', ')}</a
		>
	</p>
{/if}

{#if form && 'replayed' in form}
	<Alert variant="success" class="mt-4 max-w-2xl">
		<AlertDescription>
			{plural(form.replayed as number, 'delivery', 'deliveries')} queued again. They go out in order at the app's pace;
			watch them below.
		</AlertDescription>
	</Alert>
{:else if form && 'error' in form}
	<Alert variant="destructive" class="mt-4 max-w-2xl"><AlertDescription>{form.error}</AlertDescription></Alert>
{/if}

{#if open.length}
	<section class="mt-6" aria-labelledby="down-title">
		<h2 id="down-title" class="sr-only">Down right now</h2>
		<ul class="flex flex-col gap-2">
			{#each open as inc (inc.id)}
				<li class="rounded-md bg-warning-soft px-4 py-3">
					<p class="flex items-center gap-2 font-medium text-warning-strong">
						<StatusIcon kind="retrying" />
						{inc.destination_name} not responding since {clock(inc.started_at, data.tz, data.now)}
						<span class="font-normal text-muted-foreground">({duration(data.now - inc.started_at)})</span>
					</p>
					<p class="mt-1">
						{#if inc.waiting}
							Holding <span class="num font-medium">{count(inc.waiting)}</span>
							{inc.waiting === 1 ? 'event' : 'events'}{inc.waiting_customers
								? ` for ${plural(inc.waiting_customers, 'customer')}`
								: ''}. Each one goes out on its own, oldest first, as soon as the app answers.
						{:else}
							Nothing held right now: what it missed ran out of retries and is under Needs you. New events will wait
							here.
						{/if}
						{#if inc.next_probe_at && inc.next_probe_at > data.now}
							Next check at {clock(inc.next_probe_at, data.tz, data.now)}.
						{/if}
					</p>
					{#if inc.cause}
						<p class="mt-1 font-mono text-xs text-muted-foreground">Last answer: {inc.cause}</p>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section id="needs" class="mt-8 scroll-mt-28" aria-labelledby="needs-title">
	<h2 id="needs-title" class="text-base font-semibold">Needs you</h2>
	{#if data.needs.length === 0}
		<p class="mt-1 text-muted-foreground">
			Nothing. When an app stays down past its retry window, its events land here with a one-click replay.
		</p>
	{:else}
		<ul class="mt-3 divide-y divide-border rounded-md bg-card">
			{#each data.needs as g (g.destination_id)}
				<li class="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
					<div class="min-w-0">
						<p class="flex items-center gap-2 text-destructive-strong">
							<StatusIcon kind="needs" />
							<span class="font-medium">{plural(g.count, 'event')} not delivered to {g.destination_name}</span>
						</p>
						<p class="mt-0.5 text-[13px] text-muted-foreground">
							{g.customers ? `${plural(g.customers, 'customer')} · ` : ''}oldest received
							{clock(g.oldest, data.tz, data.now)}
						</p>
						{#if g.last_error}
							<p class="mt-0.5 truncate font-mono text-xs text-muted-foreground" title={g.last_error}>{g.last_error}</p>
						{/if}
					</div>
					<div class="flex shrink-0 items-center gap-2">
						{#if g.disabled_at !== null}
							<Button href="/connections" variant="secondary" size="sm">Re-enable app first</Button>
						{:else}
							<Button href={replayHref(g.destination_id)} variant="ghost" size="sm">Review</Button>
							<form
								method="POST"
								action="?/replay"
								{@attach enhance(() => {
									replaying = g.destination_id;
									return async ({ update }) => {
										await update();
										replaying = null;
									};
								})}
							>
								<input type="hidden" name="destination_id" value={g.destination_id}>
								<Button type="submit" size="sm" loading={replaying === g.destination_id}
									>Replay {count(g.count)}</Button
								>
							</form>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="mt-8" aria-labelledby="incidents-title">
	<h2 id="incidents-title" class="text-base font-semibold">Outages this week</h2>
	{#if past.length === 0}
		<p class="mt-1 text-muted-foreground">
			None. An outage is logged when an app fails 5 times in a row; shorter blips are retried quietly.
		</p>
	{:else}
		<ol class="mt-3 flex flex-col gap-4">
			{#each past as inc (inc.id)}
				<li class="grid gap-x-4 sm:grid-cols-[7.5rem_1fr]">
					<p class="num text-muted-foreground">
						{clock(inc.started_at, data.tz, data.now)}
					</p>
					<div>
						<p>
							<span class="font-medium">{inc.destination_name}</span> down for
							{duration((inc.ended_at ?? data.now) - inc.started_at)}.
							{plural(inc.affected, 'event')} held{inc.customers ? `, ${plural(inc.customers, 'customer')}` : ''}.
						</p>
						<p
							class="mt-0.5 flex items-center gap-1.5 text-[13px] {healed(inc)
								? 'text-muted-foreground'
								: inc.needs
									? 'text-destructive-strong'
									: 'text-warning-strong'}"
						>
							<StatusIcon kind={healed(inc) ? 'delivered' : inc.needs ? 'needs' : 'retrying'} />
							{#if healed(inc)}
								{inc.replayed ? `${plural(inc.replayed, 'event')} needed a replay, all` : 'All'}
								delivered{inc.last_delivered_at
									? ` by ${clock(inc.last_delivered_at, data.tz, data.now)}`
									: ''}{inc.replayed ? '.' : ', nothing needed you.'}
							{:else if inc.needs}
								{plural(inc.needs, 'event')} still not delivered.
								<a
									class="text-primary hover:underline"
									href={replayHref(inc.destination_id, inc.started_at, inc.ended_at)}
									>Replay them</a
								>
							{:else}
								{plural(inc.waiting, 'event')} still on the way.
							{/if}
						</p>
					</div>
				</li>
			{/each}
		</ol>
	{/if}
</section>

{#if data.stats.ever === 0}
	<section class="mt-8 max-w-2xl rounded-md bg-card px-4 py-3">
		<h2 class="font-semibold">No events yet</h2>
		<p class="mt-1 text-muted-foreground">
			Send a few from the <a href="/playground" class="text-primary hover:underline">Playground</a>, or paste an ingest
			URL from <a href="/connections" class="text-primary hover:underline">Connections</a> into Stripe, Shopify or
			GitHub.
		</p>
	</section>
{/if}
