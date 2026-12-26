<script lang="ts">
import { SAMPLE_TYPES, type Sample, sample } from '@relay/shared';
import { applyAction, deserialize, enhance } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import StatusIcon from '#lib/components/status-icon.svelte';
import { Alert, AlertDescription } from '#lib/components/ui/alert/index.js';
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from '#lib/components/ui/alert-dialog/index.js';
import { Button, button } from '#lib/components/ui/button/index.js';
import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
import { ToggleGroup, ToggleGroupItem } from '#lib/components/ui/toggle-group/index.js';
import { clock, count } from '#lib/format.js';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();

type Kind = 'stripe' | 'shopify' | 'github';
let kind = $state<Kind>('stripe');
let type = $state(SAMPLE_TYPES.stripe[0]);
let last = $state<{ sample: Sample; kind: Kind } | null>(null);
let burst = $state<{ sent: number; accepted: number; failed: number; started: number; ms: number | null } | null>(null);
let log = $state<{ at: number; label: string; result: string; id: string | null; bad: boolean }[]>([]);
let resetOpen = $state(false);

const source = $derived(data.sources.find((s) => s.kind === kind));
const ingest = $derived(source ? `${data.relayUrl}/in/${source.token}` : null);

const MODES: { value: string; label: string; hint: string }[] = [
	{ value: 'ok', label: 'Healthy', hint: 'Answers 200 at once.' },
	{ value: 'slow', label: 'Slow', hint: 'Answers 200 after 3 s.' },
	{ value: 'timeout', label: 'Hangs', hint: 'Never answers within the 10 s limit.' },
	{ value: 'flaky', label: 'Flaky', hint: 'Answers 500 to about half the requests.' },
	{ value: 'error', label: 'Erroring', hint: 'Answers 500: a bug in its handler.' },
	{ value: 'down', label: 'Down', hint: 'Answers 503, like a server mid-deploy.' },
	{ value: 'gone', label: 'Gone', hint: 'Answers 410: the endpoint was removed. Disables the destination.' },
];

function pickKind(k: Kind) {
	kind = k;
	type = SAMPLE_TYPES[k][0];
}

async function post(s: Sample): Promise<{ ok: boolean; id: string | null; duplicate: boolean; text: string }> {
	if (!ingest) return { ok: false, id: null, duplicate: false, text: 'No source to send to' };
	try {
		const res = await fetch(ingest, { method: 'POST', headers: s.headers, body: s.body });
		if (!res.ok) return { ok: false, id: null, duplicate: false, text: `HTTP ${res.status}: ${await res.text()}` };
		const body = (await res.json()) as { id: string; duplicate: boolean };
		return { ok: true, id: body.id, duplicate: body.duplicate, text: '' };
	} catch (err) {
		return { ok: false, id: null, duplicate: false, text: err instanceof Error ? err.message : String(err) };
	}
}

function record(label: string, r: Awaited<ReturnType<typeof post>>) {
	const result = !r.ok ? r.text : r.duplicate ? 'Duplicate of an event already stored: dropped' : 'Stored';
	log = [{ at: Date.now(), label, result, id: r.id, bad: !r.ok }, ...log].slice(0, 12);
}

async function sendOne() {
	const s = sample(kind, type);
	last = { sample: s, kind };
	record(type, await post(s));
	invalidateAll();
}

// Exactly the same bytes and headers again: what a sender does when it never saw our 200.
async function sendAgain() {
	if (!last) return;
	record(`${last.kind} retry of the last event`, await post(last.sample));
}

/** 100 events in about 10 s from the browser, 10 a second, every one checked for a 200. */
async function sendBurst() {
	const started = Date.now();
	burst = { sent: 0, accepted: 0, failed: 0, started, ms: null };
	const kinds: Kind[] = ['stripe', 'shopify', 'github'];
	const jobs: Promise<void>[] = [];
	for (let i = 0; i < 100; i++) {
		const k = kinds[i % 3];
		const types = SAMPLE_TYPES[k];
		jobs.push(
			(async () => {
				await new Promise((r) => setTimeout(r, i * 100));
				const s = sample(k, types[i % types.length]);
				const ks = data.sources.find((x) => x.kind === k);
				const r = ks
					? await fetch(`${data.relayUrl}/in/${ks.token}`, { method: 'POST', headers: s.headers, body: s.body })
							.then((res) => res.ok)
							.catch(() => false)
					: false;
				if (!burst) return;
				burst.sent++;
				if (r) burst.accepted++;
				else burst.failed++;
			})(),
		);
	}
	await Promise.all(jobs);
	if (burst) burst.ms = Date.now() - started;
	invalidateAll();
}

async function setMode(id: string, mode: string, flaky = 50) {
	const body = new FormData();
	body.set('id', id);
	body.set('mode', mode);
	body.set('flaky_percent', String(flaky));
	const res = await fetch('?/mode', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
	const result = deserialize(await res.text());
	if (result.type === 'failure') await applyAction(result);
	await invalidateAll();
}

const short = (id: string | null) => (id ? `${id.slice(0, 6)}…${id.slice(-4)}` : 'none');
const statusTone = (s: number) => (s >= 200 && s < 300 ? '' : 'text-destructive-strong');
</script>

<svelte:head><title>Playground · Relay</title></svelte:head>

<div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
	<div>
		<h1 class="text-xl font-semibold tracking-tight">Playground</h1>
		<p class="mt-1 max-w-2xl text-muted-foreground">
			Send made-up Stripe, Shopify and GitHub events through the real ingest URL, and decide how the two fake apps
			answer. Break one, watch the other carry on, then bring it back.
		</p>
	</div>
	<AlertDialog bind:open={resetOpen}>
		<AlertDialogTrigger class={button({ variant: 'ghost', size: 'sm' })}>Reset demo data</AlertDialogTrigger>
		<AlertDialogContent>
			<AlertDialogHeader>
				<AlertDialogTitle>Delete every event and delivery?</AlertDialogTitle>
				<AlertDialogDescription>
					Events, attempts, outages and the fake apps' logs are removed, and both apps go back to healthy. Sources,
					destinations and their URLs stay.
				</AlertDialogDescription>
			</AlertDialogHeader>
			<AlertDialogFooter>
				<AlertDialogCancel>Keep everything</AlertDialogCancel>
				<form
					method="POST"
					action="?/reset"
					{@attach enhance(() => async ({ update }) => {
						await update();
						resetOpen = false;
						log = [];
						burst = null;
					})}
				>
					<AlertDialogAction type="submit" destructive>Delete demo data</AlertDialogAction>
				</form>
			</AlertDialogFooter>
		</AlertDialogContent>
	</AlertDialog>
</div>

{#if form && 'error' in form}
	<Alert variant="destructive" class="mt-4 max-w-2xl"><AlertDescription>{form.error}</AlertDescription></Alert>
{:else if form && 'reset' in form}
	<Alert variant="success" class="mt-4 max-w-2xl"><AlertDescription>Demo data cleared.</AlertDescription></Alert>
{/if}

<div class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,24rem)_1fr]">
	<section aria-labelledby="send-title">
		<h2 id="send-title" class="text-base font-semibold">1. Send events</h2>
		<div class="mt-3 flex flex-col gap-3 rounded-md bg-card p-4">
			<ToggleGroup value={kind} label="Sender" onValueChange={(v) => v && pickKind(v as Kind)} class="w-full">
				{#each data.sources as s (s.id)}
					<ToggleGroupItem value={s.kind} class="flex-1">{s.name}</ToggleGroupItem>
				{/each}
			</ToggleGroup>
			<div class="flex flex-col gap-1.5">
				<label for="sample-type" class="font-medium">Event</label>
				<NativeSelect id="sample-type" bind:value={type} class="font-mono">
					{#each SAMPLE_TYPES[kind] as t (t)}
						<NativeSelectOption value={t}>{t}</NativeSelectOption>
					{/each}
				</NativeSelect>
			</div>
			<div class="flex flex-wrap gap-2">
				<Button onclick={sendOne} disabled={!ingest}>Send one</Button>
				<Button
					variant="secondary"
					onclick={sendAgain}
					disabled={!last}
					title="Same bytes and headers again, as a sender retrying"
				>
					Send it again
				</Button>
			</div>
			<div class="border-t border-border pt-3">
				<Button variant="secondary" onclick={sendBurst} disabled={!!burst && burst.ms === null} class="w-full">
					Send 100 mixed events over 10 s
				</Button>
				{#if burst}
					<p class="mt-2 text-[13px]" aria-live="polite">
						<span class="num">{burst.sent}</span>/100 sent ·
						<span class="num">{burst.accepted}</span> stored{#if burst.failed}
							· <span class="num text-destructive-strong">{burst.failed} refused</span>
						{/if}
						{#if burst.ms !== null}
							<span class="text-muted-foreground">· done in {(burst.ms / 1000).toFixed(1)} s</span>
						{/if}
					</p>
				{/if}
			</div>
		</div>

		{#if log.length}
			<ol class="mt-3 flex flex-col gap-1 text-[13px]" aria-label="What you sent">
				{#each log as l, i (l.at + i)}
					<li class="flex items-baseline gap-2">
						<time class="num shrink-0 text-muted-foreground">{clock(l.at, data.tz)}</time>
						<span class="truncate font-mono">{l.label}</span>
						<span class="ml-auto shrink-0 {l.bad ? 'text-destructive-strong' : 'text-muted-foreground'}">
							{#if l.id}
								<a href="/events/{l.id}" class="hover:underline">{l.result}</a>
							{:else}
								{l.result}
							{/if}
						</span>
					</li>
				{/each}
			</ol>
		{/if}
		<p class="mt-3 text-[13px] text-muted-foreground">
			Each sender's real header shape, made-up data. Signatures are placeholders.
		</p>
	</section>

	<section aria-labelledby="apps-title">
		<h2 id="apps-title" class="text-base font-semibold">2. Decide how each app answers</h2>
		{#if data.receiversError}
			<p class="mt-2 text-destructive-strong">{data.receiversError}</p>
		{/if}
		<div class="mt-3 grid gap-4 xl:grid-cols-2">
			{#each data.receivers as r (r.id)}
				<article class="flex min-w-0 flex-col rounded-md bg-card" aria-labelledby="rcv-{r.id}">
					<header class="flex flex-col gap-3 p-4">
						<div class="flex items-baseline justify-between gap-3">
							<h3 id="rcv-{r.id}" class="font-semibold">{r.name}</h3>
							{#if r.destination}
								<a href="/destinations" class="truncate text-[13px] text-muted-foreground hover:text-foreground">
									{#if r.destination.disabled_at}
										<span class="text-destructive-strong">disabled in Relay</span>
									{:else if r.destination.circuit === 'open'}
										<span class="text-warning-strong">Relay is holding its events</span>
									{:else}
										receiving from Relay
									{/if}
								</a>
							{:else}
								<span class="text-[13px] text-muted-foreground">no destination points here</span>
							{/if}
						</div>
						<!-- Seven modes do not fit one segmented track at card width, so these are pressed buttons that wrap. -->
						<fieldset class="flex flex-wrap gap-1">
							<legend class="sr-only">How {r.name} answers</legend>
							{#each MODES as m (m.value)}
								<Button
									size="xs"
									variant={r.mode === m.value ? 'secondary' : 'ghost'}
									aria-pressed={r.mode === m.value}
									title={m.hint}
									class={r.mode === m.value ? 'text-foreground' : 'text-muted-foreground'}
									onclick={() => r.mode !== m.value && setMode(r.id, m.value, r.flaky_percent)}
									>{m.label}</Button
								>
							{/each}
						</fieldset>
						<p class="text-[13px] text-muted-foreground">{MODES.find((m) => m.value === r.mode)?.hint}</p>
					</header>
					<div class="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">
						<span class="num text-foreground">{count(r.total)}</span> requests ·
						<span class="num text-foreground">{count(r.unique_events)}</span> distinct events
						{#if r.total > r.unique_events}
							· <span class="num">{count(r.total - r.unique_events)}</span> redeliveries (same webhook-id)
						{/if}
					</div>
					{#if r.recent.length === 0}
						<p class="border-t border-border px-4 py-3 text-[13px] text-muted-foreground">Nothing received yet.</p>
					{:else}
						<ol
							class="max-h-80 overflow-y-auto border-t border-border px-4 py-1"
							aria-label="Latest requests to {r.name}"
						>
							{#each r.recent as x (x.id)}
								<li class="flex items-baseline gap-3 py-1 text-[13px]">
									<time class="num shrink-0 whitespace-nowrap text-muted-foreground"
										>{clock(x.received_at, data.tz, data.now)}</time
									>
									{#if x.webhook_id}
										<a href="/events/{x.webhook_id}" class="min-w-0 truncate font-mono text-xs hover:underline"
											>{short(x.webhook_id)}</a
										>
									{:else}
										<span class="font-mono text-xs text-muted-foreground">no id</span>
									{/if}
									<span class="whitespace-nowrap text-muted-foreground">try {x.attempt ?? '?'}</span>
									{#if x.copies > 1}
										<span
											class="inline-flex items-center gap-1 text-warning-strong"
											title="This app got this webhook-id {x.copies} times"
										>
											<StatusIcon kind="retrying" />{x.copies}×
										</span>
									{/if}
									<span class="num ml-auto font-mono {statusTone(x.status)}">
										{x.mode === 'timeout' ? 'hung' : x.status}
									</span>
								</li>
							{/each}
						</ol>
					{/if}
				</article>
			{/each}
		</div>
		<p class="mt-3 text-[13px] text-muted-foreground">
			A request that ends in failure still shows here: the app saw it, Relay did not get a good answer. Repeats of one
			webhook-id are what an app's handler must skip.
		</p>
	</section>
</div>
