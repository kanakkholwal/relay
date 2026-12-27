<script lang="ts">
import { enhance } from '$app/forms';
import { Alert, AlertDescription } from '#lib/components/ui/alert/index.js';
import { Button } from '#lib/components/ui/button/index.js';
import { Field, FieldLabel } from '#lib/components/ui/field/index.js';
import { NativeSelect, NativeSelectOption } from '#lib/components/ui/native-select/index.js';
import { clock, count, plural } from '#lib/format.js';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();
let busy = $state(false);

const f = $derived(data.filter);
const p = $derived(data.preview);
const dest = $derived(data.destinations.find((d) => d.id === f?.destinationId));
const includes = (s: string) => f?.states.includes(s as never) ?? s === 'needs_attention';
const fixedWindow = $derived(!data.range && f?.from != null);

function syncStates(form: HTMLFormElement | null) {
	const field = form?.querySelector<HTMLInputElement>('input[name=states]');
	if (!form || !field) return;
	const boxes = [...form.querySelectorAll<HTMLInputElement>('fieldset input[type=checkbox]')];
	field.value = boxes
		.filter((b) => b.checked)
		.map((b) => b.value)
		.join(',');
}

// The filter form is a GET: every change re-runs the preview, so the count is never stale.
const refresh = (e: Event) => (e.currentTarget as HTMLFormElement).requestSubmit();
</script>

<svelte:head><title>Replay · Relay</title></svelte:head>

<h1 class="text-xl font-semibold tracking-tight">Replay</h1>
<p class="mt-1 max-w-2xl text-muted-foreground">
	Send stored events to an app again. They keep their webhook-id, so an app that already processed one can skip it.
</p>

{#if form && 'replayed' in form}
	<Alert variant="success" class="mt-4 max-w-2xl">
		<AlertDescription>
			<p>
				{plural(form.replayed as number, 'delivery', 'deliveries')} queued. Follow them on
				<a href="/events" class="underline">Events</a>; anything that fails again comes back to Needs you.
			</p>
		</AlertDescription>
	</Alert>
{:else if form && 'error' in form}
	<Alert variant="destructive" class="mt-4 max-w-2xl"><AlertDescription>{form.error}</AlertDescription></Alert>
{/if}

<div class="mt-6 grid gap-8 lg:grid-cols-[minmax(0,22rem)_1fr]">
	<form
		method="GET"
		class="flex flex-col gap-4"
		onchange={refresh}
		data-sveltekit-reset="false"
		data-sveltekit-noscroll
	>
		<Field>
			<FieldLabel for="destination">To app</FieldLabel>
			<NativeSelect id="destination" name="destination" value={f?.destinationId ?? ''}>
				<NativeSelectOption value="" disabled>Pick an app</NativeSelectOption>
				{#each data.destinations as d (d.id)}
					<NativeSelectOption value={d.id}>
						{d.name}{d.needs ? ` (${count(d.needs)} need you)` : ''}{d.disabled_at ? ' (disabled)' : ''}
					</NativeSelectOption>
				{/each}
			</NativeSelect>
		</Field>

		<fieldset class="flex flex-col gap-1.5">
			<legend class="mb-1.5 font-medium">Which events</legend>
			<!-- A checkbox group posts one value per box; the hidden field joins them for the server. -->
			{#each [
				['needs_attention', 'Ran out of retries (needs you)'],
				['retrying', 'Still retrying'],
				['delivered', 'Already delivered'],
			] as [value, label] (value)}
				<label class="flex min-h-8 items-center gap-2 pointer-coarse:min-h-[44px]">
					<input
						type="checkbox"
						{value}
						checked={includes(value)}
						class="size-4 accent-primary"
						onchange={(e) => syncStates(e.currentTarget.form)}
					>
					{label}
				</label>
			{/each}
			<input type="hidden" name="states" value={f?.states.join(',') ?? 'needs_attention'}>
		</fieldset>

		<Field>
			<FieldLabel for="range">Received</FieldLabel>
			<NativeSelect id="range" name="range" value={data.range ?? (fixedWindow ? 'window' : '')}>
				{#if fixedWindow && f?.from != null}
					<NativeSelectOption value="window">
						{clock(f.from, data.tz, data.now)} to {f?.to ? clock(f.to, data.tz, data.now) : 'now'}
					</NativeSelectOption>
				{/if}
				<NativeSelectOption value="">Any time</NativeSelectOption>
				<NativeSelectOption value="hour">Last hour</NativeSelectOption>
				<NativeSelectOption value="day">Last 24 hours</NativeSelectOption>
				<NativeSelectOption value="week">Last 7 days</NativeSelectOption>
			</NativeSelect>
			{#if fixedWindow && !data.range}
				<input type="hidden" name="from" value={f?.from}>
				{#if f?.to}
					<input type="hidden" name="to" value={f.to}>
				{/if}
			{/if}
		</Field>

		<div class="grid grid-cols-2 gap-3">
			<Field>
				<FieldLabel for="source">From</FieldLabel>
				<NativeSelect id="source" name="source" value={f?.sourceId ?? ''}>
					<NativeSelectOption value="">Any source</NativeSelectOption>
					{#each data.sources as s (s.id)}
						<NativeSelectOption value={s.id}>{s.name}</NativeSelectOption>
					{/each}
				</NativeSelect>
			</Field>
			<Field>
				<FieldLabel for="type">Type</FieldLabel>
				<NativeSelect id="type" name="type" value={f?.eventType ?? ''}>
					<NativeSelectOption value="">Any type</NativeSelectOption>
					{#each data.types as t (t)}
						<NativeSelectOption value={t}>{t}</NativeSelectOption>
					{/each}
				</NativeSelect>
			</Field>
		</div>
		<noscript><Button type="submit" variant="secondary">Update count</Button></noscript>
	</form>

	<section aria-live="polite" aria-labelledby="preview-title" class="lg:pt-6">
		<h2 id="preview-title" class="sr-only">What will be sent</h2>
		{#if !f}
			<p class="text-muted-foreground">Pick an app to see how many events would go out.</p>
		{:else if data.previewError}
			<p class="text-destructive-strong">{data.previewError}</p>
		{:else if p}
			{#if p.count === 0}
				<p class="text-lg">No events match.</p>
				<p class="mt-1 text-muted-foreground">
					{includes('needs_attention') && !includes('delivered')
						? `Nothing is waiting on you for ${dest?.name}. Tick "Already delivered" to resend events it got.`
						: 'Widen the time range or clear the source and type.'}
				</p>
			{:else}
				<p class="text-2xl font-semibold tracking-tight">
					<span class="num">{count(p.count - p.disabled)}</span>
					{p.count - p.disabled === 1 ? 'event' : 'events'} to {dest?.name}
				</p>
				<p class="mt-1 text-muted-foreground">
					{p.customers ? `${plural(p.customers, 'customer')} · ` : ''}received
					{p.oldest && p.newest
						? p.oldest === p.newest
							? clock(p.oldest, data.tz, data.now)
							: `${clock(p.oldest, data.tz, data.now)} to ${clock(p.newest, data.tz, data.now)}`
						: ''}
				</p>
				<p class="mt-3 max-w-prose text-[13px] text-muted-foreground">
					They go out oldest first, {dest?.max_concurrency ?? 5} at a time, through the same lane as live traffic, so a
					big replay never floods the app or delays its other events.
				</p>
				{#if includes('delivered')}
					<p class="mt-2 max-w-prose text-[13px] text-warning-strong">
						Includes events {dest?.name} already accepted. It will get them again; its handler should skip webhook-ids
						it has seen.
					</p>
				{/if}
				{#if p.disabled}
					<p class="mt-2 max-w-prose text-[13px] text-destructive-strong">
						{dest?.name} is disabled after answering 410 Gone.
						<a href="/connections" class="underline">Re-enable it</a> before replaying.
					</p>
				{:else}
					<form
						method="POST"
						class="mt-4"
						{@attach enhance(() => {
							busy = true;
							return async ({ update }) => {
								await update({ reset: false });
								busy = false;
							};
						})}
					>
						<input type="hidden" name="destination" value={f.destinationId}>
						<input type="hidden" name="states" value={f.states.join(',')}>
						{#if f.sourceId}
							<input type="hidden" name="source" value={f.sourceId}>
						{/if}
						{#if f.eventType}
							<input type="hidden" name="type" value={f.eventType}>
						{/if}
						{#if f.from != null}
							<input type="hidden" name="from" value={f.from}>
						{/if}
						{#if f.to != null}
							<input type="hidden" name="to" value={f.to}>
						{/if}
						<Button type="submit" size="lg" loading={busy}> Replay {plural(p.count, 'event')} </Button>
					</form>
				{/if}
			{/if}
		{/if}
	</section>
</div>
