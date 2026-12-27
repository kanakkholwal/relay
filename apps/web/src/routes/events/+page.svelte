<script lang="ts">
import { CopyButton } from '#lib/components/ui/copy-button/index.js';
import { SearchInput } from '#lib/components/ui/search-input/index.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '#lib/components/ui/table/index.js';
import DeliveryStatus from '#lib/components/delivery-status.svelte';
import { ago, bytes, count, dayLabel, timeOfDay } from '#lib/format.js';
import type { PageProps } from './$types';

let { data }: PageProps = $props();

const ingestUrl = (token: string) => `${data.relayUrl}/in/${token}`;
const iso = (ms: number) => new Date(ms).toISOString();
const filters = [
	{ value: null, label: 'All' },
	{ value: 'needs', label: 'Needs you' },
	{ value: 'held', label: 'Held' },
	{ value: 'retrying', label: 'Retrying' },
	{ value: 'delivered', label: 'Delivered' },
];
const href = (over: Record<string, string | null>) => {
	const q = new URLSearchParams();
	const all = { q: data.q || null, status: data.status, ...over };
	for (const [k, v] of Object.entries(all)) if (v) q.set(k, v);
	return `/events${q.size ? `?${q}` : ''}`;
};
const filtered = $derived(!!data.q || !!data.status);

// Decision (product): rows sit under day headings and show only the time, so a burst reads as a column of clock times.
const groups = $derived.by(() => {
	const out: { day: string; events: typeof data.events }[] = [];
	for (const event of data.events) {
		const day = dayLabel(event.received_at, data.tz, data.now);
		if (out.at(-1)?.day !== day) out.push({ day, events: [] });
		out.at(-1)?.events.push(event);
	}
	return out;
});

// j/k walk the visible rows (table on desktop, list on phone); Enter follows the focused link.
function onKey(e: KeyboardEvent) {
	if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select')) return;
	if (e.key !== 'j' && e.key !== 'k') return;
	const rows = [...document.querySelectorAll<HTMLAnchorElement>('a[data-row]')].filter((a) => a.offsetParent);
	if (!rows.length) return;
	e.preventDefault();
	const at = rows.indexOf(document.activeElement as HTMLAnchorElement);
	const next = at === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (e.key === 'j' ? 1 : -1)));
	rows[next].focus();
	rows[next].scrollIntoView({ block: 'nearest' });
}
</script>

<svelte:window onkeydown={onKey} />

<svelte:head><title>Events · Relay</title></svelte:head>

<div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
	<h1 class="text-xl font-semibold tracking-tight">Events</h1>
	<p class="text-muted-foreground">
		<span class="num text-foreground">{count(data.today)}</span> received in the last 24 hours
	</p>
</div>

<div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
	<form method="GET" action="/events" class="w-full sm:max-w-sm">
		{#if data.status}
			<input type="hidden" name="status" value={data.status}>
		{/if}
		<SearchInput
			name="q"
			label="Search events"
			placeholder="Order number, email, event type or id"
			value={data.q}
			shortcut="/"
			data-search
		/>
	</form>
	<nav class="scrollbar-none flex gap-1 overflow-x-auto" aria-label="Filter by status">
		{#each filters as f (f.label)}
			<a
				href={href({ status: f.value, before: null })}
				aria-current={data.status === f.value ? 'true' : undefined}
				class="inline-flex shrink-0 items-center rounded-sm px-2 py-1 text-muted-foreground hover:text-foreground aria-[current=true]:bg-muted aria-[current=true]:text-foreground pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] justify-center"
				>{f.label}</a
			>
		{/each}
	</nav>
</div>

{#if data.events.length === 0 && filtered}
	<p class="mt-6 text-muted-foreground">
		No events match{data.q ? ` "${data.q}"` : ''}{data.status
			? ` with status ${filters.find((f) => f.value === data.status)?.label.toLowerCase()}`
			: ''}.
		<a href="/events" class="text-primary hover:underline">Clear filters</a>
	</p>
{:else if data.events.length === 0 && !data.paged}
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
					<TableHead class="w-24">Received</TableHead>
					<TableHead class="w-24">Source</TableHead>
					<TableHead>Type</TableHead>
					<TableHead>Customer</TableHead>
					<TableHead class="w-56">Delivery</TableHead>
					<TableHead class="w-20 text-right">Size</TableHead>
				</TableRow>
			</TableHeader>
			{#each groups as group (group.day)}
				<TableBody>
					<TableRow class="hover:bg-transparent">
						<TableHead colspan={6} class="pt-4 text-xs font-medium text-muted-foreground">
							{group.day}
						</TableHead>
					</TableRow>
					{#each group.events as event (event.id)}
						<TableRow class="relative cursor-pointer hover:bg-accent has-[a:focus-visible]:bg-accent">
							<TableCell class="num whitespace-nowrap"
								><time datetime={iso(event.received_at)} title={ago(event.received_at, data.now)}
									>{timeOfDay(event.received_at, data.tz)}</time
								></TableCell
							>
							<TableCell>{event.source_name}</TableCell>
							<TableCell class="font-mono text-[13px]"
								><a
									data-row
									href="/events/{event.id}"
									class="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
									>{event.event_type}</a
								></TableCell
							>
							<TableCell class="max-w-64 truncate text-muted-foreground" title={event.customer ?? undefined}
								>{event.customer ?? ''}</TableCell
							>
							<TableCell><DeliveryStatus counts={event} /></TableCell>
							<TableCell class="text-right text-muted-foreground">{bytes(event.body_bytes)}</TableCell>
						</TableRow>
					{/each}
				</TableBody>
			{/each}
		</Table>
	</div>

	<div class="mt-4 sm:hidden">
		{#each groups as group (group.day)}
			<h2 class="pt-3 pb-1 text-xs font-medium text-muted-foreground">{group.day}</h2>
			<ul class="divide-y divide-border">
				{#each group.events as event (event.id)}
					<li class="relative flex min-h-11 flex-col justify-center py-2">
						<div class="flex items-baseline justify-between gap-3">
							<a data-row href="/events/{event.id}" class="truncate font-mono text-[13px] after:absolute after:inset-0"
								>{event.event_type}</a
							>
							<time class="num shrink-0 text-muted-foreground" datetime={iso(event.received_at)}
								>{timeOfDay(event.received_at, data.tz)}</time
							>
						</div>
						<div class="flex items-baseline justify-between gap-3 text-[13px]">
							<span class="min-w-0 truncate text-muted-foreground"
								>{event.customer ? `${event.customer} · ${event.source_name}` : event.source_name}</span
							>
							<DeliveryStatus counts={event} />
						</div>
					</li>
				{/each}
			</ul>
		{/each}
	</div>

	{#if data.events.length === 0}
		<p class="mt-6 text-muted-foreground">No older events.</p>
	{/if}

	<nav class="mt-4 flex gap-4" aria-label="Pages">
		{#if data.paged}
			<a href={href({})} class="text-primary hover:underline">Newest</a>
		{/if}
		{#if data.older}
			<a href={href({ before: data.older })} class="text-primary hover:underline">Older events</a>
		{/if}
	</nav>
{/if}
