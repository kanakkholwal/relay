<script lang="ts">
import { enhance } from '$app/forms';
import StatusIcon from '#lib/components/status-icon.svelte';
import { Alert, AlertDescription } from '#lib/components/ui/alert/index.js';
import { Button } from '#lib/components/ui/button/index.js';
import { CopyButton } from '#lib/components/ui/copy-button/index.js';
import { ShowMore, ShowMoreContent, ShowMoreTrigger } from '#lib/components/ui/show-more/index.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '#lib/components/ui/tabs/index.js';
import { bytes, clock } from '#lib/format.js';
import { deliveryStatus, TONE, TRIGGER_LABEL } from '#lib/status.js';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();
let replaying = $state<string | null>(null);

const e = $derived(data.event);
const pretty = $derived.by(() => {
	if (e.body_encoding !== 'utf8') return e.body;
	try {
		return JSON.stringify(JSON.parse(e.body), null, 2);
	} catch {
		return e.body;
	}
});
const headers = $derived(JSON.parse(e.headers) as [string, string][]);
const attemptsFor = (id: string) => data.attempts.filter((a) => a.delivery_id === id);
const full = (ms: number) =>
	new Intl.DateTimeFormat('en-GB', { timeZone: data.tz, dateStyle: 'medium', timeStyle: 'medium' }).format(ms);
const ok = (s: number | null) => s !== null && s >= 200 && s < 300;
const responseHeaders = (raw: string | null) => (raw ? (JSON.parse(raw) as [string, string][]) : []);
</script>

<svelte:head><title>{e.event_type} · Relay</title></svelte:head>

<a
	href="/events"
	class="inline-flex min-h-6 items-center text-muted-foreground hover:text-foreground pointer-coarse:min-h-[44px]"
	>← Events</a
>

<h1 class="mt-2 break-all font-mono text-lg font-medium">{e.event_type}</h1>
<dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px] sm:grid-cols-[auto_1fr_auto_1fr]">
	<dt class="text-muted-foreground">From</dt>
	<dd>{e.source_name}</dd>
	<dt class="text-muted-foreground">Received</dt>
	<dd><time datetime={new Date(e.received_at).toISOString()}>{full(e.received_at)}</time></dd>
	<dt class="text-muted-foreground">Customer</dt>
	<dd class="truncate">{e.customer ?? 'not in payload'}</dd>
	<dt class="text-muted-foreground">Size</dt>
	<dd>{bytes(e.body_bytes)}</dd>
	<dt class="text-muted-foreground">webhook-id</dt>
	<dd class="flex min-w-0 items-center gap-1">
		<code class="truncate font-mono text-xs">{e.id}</code>
		<CopyButton text={e.id} label="Copy webhook-id" />
	</dd>
	<dt class="text-muted-foreground">Sender's id</dt>
	<dd class="truncate font-mono text-xs leading-5" title="Duplicates with this id from the sender were dropped">
		{e.dedupe_key ?? 'none sent'}
	</dd>
</dl>

{#if form && 'error' in form}
	<Alert variant="destructive" class="mt-4 max-w-2xl"><AlertDescription>{form.error}</AlertDescription></Alert>
{/if}

<section class="mt-6" aria-labelledby="deliveries-title">
	<h2 id="deliveries-title" class="text-base font-semibold">Where it went</h2>
	{#if data.deliveries.length === 0}
		<p class="mt-1 text-muted-foreground">
			Nowhere: no destination was subscribed to {e.source_name}
			{e.event_type} events when it arrived. Add one on
			<a href="/connections" class="text-primary hover:underline">Connections</a>.
		</p>
	{/if}
	<div class="mt-3 flex flex-col gap-3">
		{#each data.deliveries as d (d.id)}
			<article class="rounded-md bg-card" aria-labelledby="dst-{d.id}">
				<header class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
					<div class="min-w-0">
						<p class="flex flex-wrap items-center gap-x-3 gap-y-1">
							<span id="dst-{d.id}" class="font-semibold">{d.destination_name}</span>
							<span class="inline-flex items-center gap-1.5 {TONE[deliveryStatus(d).kind]}">
								<StatusIcon kind={deliveryStatus(d).kind} />
								<span class={d.state === 'needs_attention' ? 'font-medium' : ''}>{deliveryStatus(d).label}</span>
							</span>
							<span class="text-[13px] text-muted-foreground">
								{#if d.state === 'delivered' && d.delivered_at}
									at {clock(d.delivered_at, data.tz, data.now)}
								{:else if (d.state === 'retrying' || d.state === 'pending') &&
									d.next_attempt_at &&
									d.circuit !== 'open'}
									next try {d.next_attempt_at <= data.now ? 'now' : `at ${clock(d.next_attempt_at, data.tz, data.now)}`}
								{/if}
							</span>
						</p>
						<code class="block truncate font-mono text-xs text-muted-foreground">{d.destination_url}</code>
						{#if d.state === 'needs_attention' && d.last_error}
							<p class="mt-1 text-[13px] text-destructive-strong">{d.last_error}</p>
						{/if}
					</div>
					{#if d.state !== 'delivering' && d.state !== 'pending' && d.disabled_at === null}
						<form
							method="POST"
							action="?/replay"
							class="shrink-0"
							{@attach enhance(() => {
								replaying = d.id;
								return async ({ update }) => {
									await update();
									replaying = null;
								};
							})}
						>
							<input type="hidden" name="delivery_id" value={d.id}>
							<Button
								type="submit"
								size="sm"
								variant={d.state === 'needs_attention' ? 'default' : 'secondary'}
								loading={replaying === d.id}
							>
								{d.state === 'delivered' ? 'Send again' : 'Replay now'}
							</Button>
						</form>
					{:else if d.disabled_at !== null}
						<Button href="/connections" size="sm" variant="secondary" class="shrink-0">Re-enable app to replay</Button>
					{/if}
				</header>

				{#if attemptsFor(d.id).length}
					<ol class="border-t border-border px-4 py-2" aria-label="Attempts, newest first">
						{#each attemptsFor(d.id) as a (a.id)}
							<li class="py-1.5">
								<details class="group">
									<summary
										class="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5 rounded-sm text-[13px] pointer-coarse:min-h-[44px] pointer-coarse:items-center [&::-webkit-details-marker]:hidden"
									>
										<span class="num w-6 text-muted-foreground">#{a.n}</span>
										<time class="num shrink-0 whitespace-nowrap text-muted-foreground"
											>{clock(a.started_at, data.tz, data.now)}</time
										>
										<span class="whitespace-nowrap text-muted-foreground">{TRIGGER_LABEL[a.trigger] ?? a.trigger}</span>
										{#if a.status !== null}
											<span class="num font-mono {ok(a.status) ? '' : 'text-destructive-strong'}">HTTP {a.status}</span>
										{:else if a.finished_at === null && !a.error}
											<span class="text-muted-foreground">Sending…</span>
										{:else}
											<span class="text-destructive-strong">No response</span>
										{/if}
										{#if a.latency_ms !== null}
											<span class="num text-muted-foreground">{a.latency_ms} ms</span>
										{/if}
										<span class="ml-auto text-muted-foreground group-open:hidden">Response ›</span>
										{#if a.error && !ok(a.status)}
											<span class="basis-full pl-9 text-muted-foreground">{a.error}</span>
										{/if}
									</summary>
									<div class="mt-2 ml-9 flex flex-col gap-2">
										{#if a.response_body}
											<pre
												class="max-h-64 overflow-auto rounded-sm bg-background p-2 font-mono text-xs whitespace-pre-wrap break-all"
											>{a.response_body}</pre>
										{:else}
											<p class="text-[13px] text-muted-foreground">
												{a.status === null ? 'Nothing came back.' : 'Empty response body.'}
											</p>
										{/if}
										{#if responseHeaders(a.response_headers).length}
											<dl class="grid grid-cols-[auto_1fr] gap-x-3 font-mono text-xs">
												{#each responseHeaders(a.response_headers) as [k, v], i (i)}
													<dt class="text-muted-foreground">{k}</dt>
													<dd class="break-all">{v}</dd>
												{/each}
											</dl>
										{/if}
									</div>
								</details>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">
						{d.circuit === 'open' ? 'Not tried yet: held until the app answers its health check.' : 'Not tried yet.'}
					</p>
				{/if}
			</article>
		{/each}
	</div>
</section>

<section class="mt-8" aria-labelledby="payload-title">
	<div class="flex items-baseline justify-between gap-4">
		<h2 id="payload-title" class="text-base font-semibold">What arrived</h2>
		<CopyButton text={e.body} label="Copy raw body" />
	</div>
	<p class="mt-1 text-[13px] text-muted-foreground">
		Stored byte for byte and forwarded unchanged, so the sender's own signature still verifies.
	</p>
	<Tabs value="body" variant="underline" class="mt-3">
		<TabsList>
			<TabsTrigger value="body">Body</TabsTrigger>
			<TabsTrigger value="headers">Headers ({headers.length})</TabsTrigger>
		</TabsList>
		<TabsContent value="body">
			{#if e.body_encoding === 'base64'}
				<p class="mb-2 text-[13px] text-muted-foreground">Not UTF-8 text, shown as base64.</p>
			{/if}
			<ShowMore lines={24} maxHeight={640} label="Event body">
				<ShowMoreContent>
					<pre class="font-mono text-xs leading-5 whitespace-pre-wrap break-all">{pretty}</pre>
				</ShowMoreContent>
				<ShowMoreTrigger moreLabel="Show the whole body" lessLabel="Collapse" />
			</ShowMore>
		</TabsContent>
		<TabsContent value="headers">
			<dl class="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-1 font-mono text-xs">
				{#each headers as [k, v], i (i)}
					<dt class="text-muted-foreground">{k}</dt>
					<dd class="break-all">{v}</dd>
				{/each}
			</dl>
		</TabsContent>
	</Tabs>
</section>
