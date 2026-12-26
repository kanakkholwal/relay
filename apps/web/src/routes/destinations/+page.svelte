<script lang="ts">
import { enhance } from '$app/forms';
import StatusIcon from '#lib/components/status-icon.svelte';
import { Alert, AlertDescription } from '#lib/components/ui/alert/index.js';
import { Button } from '#lib/components/ui/button/index.js';
import { CopyButton } from '#lib/components/ui/copy-button/index.js';
import { Field, FieldDescription, FieldError, FieldLabel } from '#lib/components/ui/field/index.js';
import { Input } from '#lib/components/ui/input/index.js';
import { clock, count, duration } from '#lib/format.js';
import { destinationHealth, TONE } from '#lib/status.js';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();
let busy = $state(false);

const errors = $derived(form && 'errors' in form ? (form.errors as Record<string, string>) : {});
const values = $derived(form && 'values' in form ? form.values : null);
const rows = $derived(data.destinations.map((d) => ({ ...d, health: destinationHealth(d) })));
const subsFor = (id: string) => data.subscriptions.filter((s) => s.destination_id === id);
</script>

<svelte:head><title>Destinations · Relay</title></svelte:head>

<div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
	<h1 class="text-xl font-semibold tracking-tight">Destinations</h1>
	<p class="text-muted-foreground">Each app gets its own lane: a slow or broken one never holds up the others.</p>
</div>

{#if data.destinations.length === 0}
	<p class="mt-6 max-w-xl text-muted-foreground">
		No destinations yet. Events are being stored, but they go nowhere until you add the app that should get them.
	</p>
{:else}
	<ul class="mt-4 divide-y divide-border rounded-md bg-card">
		{#each rows as dest (dest.id)}
			<li class="grid gap-x-6 gap-y-1 px-3 py-2.5 sm:grid-cols-[1fr_auto]">
				<div class="min-w-0">
					<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
						<span class="font-semibold">{dest.name}</span>
						<span class="inline-flex items-center gap-1.5 {TONE[dest.health.kind]}">
							<StatusIcon kind={dest.health.kind} />
							<span class={dest.health.kind === 'needs' ? 'font-medium' : ''}>{dest.health.label}</span>
							{#if dest.health.since}
								<span class="text-muted-foreground">since {clock(dest.health.since, data.tz, data.now)}</span>
							{/if}
							{#if dest.disabled_at !== null}
								<form method="POST" action="?/enable" {@attach enhance()}>
									<input type="hidden" name="id" value={dest.id}>
									<Button type="submit" size="sm" variant="secondary">Re-enable</Button>
								</form>
							{/if}
						</span>
					</div>
					<code class="block truncate font-mono text-xs text-muted-foreground">{dest.url}</code>
					<p class="mt-1 text-[13px] text-muted-foreground">
						{#each subsFor(dest.id) as sub, i (sub.source_name)}
							{i > 0 ? ' · ' : ''}{sub.source_name}: {sub.event_types ? sub.event_types.join(', ') : 'every event'}
						{/each}
					</p>
				</div>
				<div class="flex flex-col gap-1 text-[13px] text-muted-foreground sm:items-end">
					<span><span class="num text-foreground">{count(dest.delivered_24h)}</span> delivered in 24h</span>
					<span>Retries for {duration(dest.retry_window_ms)}, then asks you</span>
					<span>
						{dest.last_delivered_at
							? `Last delivery ${clock(dest.last_delivered_at, data.tz, data.now)}`
							: 'Nothing delivered yet'}
					</span>
					<span class="flex items-center gap-1">
						Signing secret <CopyButton text={dest.signing_secret} label="Copy" />
					</span>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<section class="mt-8 max-w-xl" aria-labelledby="add-title">
	<h2 id="add-title" class="text-base font-semibold">Add a destination</h2>
	<p class="mt-1 text-muted-foreground">
		New events from the sources you pick are sent here. Events that arrived earlier are not.
	</p>

	{#if form && 'created' in form}
		<Alert variant="success" class="mt-4">
			<AlertDescription>
				{form.created} added. Verify our <code class="font-mono">webhook-signature</code> header with its signing
				secret.
			</AlertDescription>
		</Alert>
	{/if}
	{#if errors.form}
		<Alert variant="destructive" class="mt-4"><AlertDescription>{errors.form}</AlertDescription></Alert>
	{/if}

	<form
		method="POST"
		action="?/create"
		class="mt-4 flex flex-col gap-4"
		{@attach enhance(() => {
			busy = true;
			return async ({ update }) => {
				await update();
				busy = false;
			};
		})}
	>
		<Field>
			<FieldLabel for="name">Name</FieldLabel>
			<Input
				id="name"
				name="name"
				placeholder="e.g. Orders app"
				value={values?.name ?? ''}
				aria-invalid={!!errors.name || undefined}
			/>
			{#if errors.name}
				<FieldError>{errors.name}</FieldError>
			{/if}
		</Field>
		<Field>
			<FieldLabel for="url">URL</FieldLabel>
			<Input
				id="url"
				name="url"
				type="url"
				inputmode="url"
				placeholder="e.g. https://orders.example.com/webhooks"
				class="font-mono"
				value={values?.url ?? ''}
				aria-invalid={!!errors.url || undefined}
			/>
			{#if errors.url}
				<FieldError>{errors.url}</FieldError>
			{/if}
		</Field>
		<fieldset class="flex flex-col gap-2">
			<legend class="mb-2 font-medium">Sources</legend>
			{#each data.sources as source (source.id)}
				<label class="flex min-h-8 items-center gap-2">
					<input
						type="checkbox"
						name="sources"
						value={source.id}
						checked={values ? values.sources.includes(source.id) : true}
						class="size-4 accent-primary"
					>
					{source.name}
				</label>
			{/each}
			{#if errors.sources}
				<p role="alert" class="text-destructive-strong text-[13px]">{errors.sources}</p>
			{/if}
		</fieldset>
		<Field>
			<FieldLabel for="event_types"
				>Event types <span class="font-normal text-muted-foreground">(optional)</span></FieldLabel
			>
			<Input
				id="event_types"
				name="event_types"
				placeholder="e.g. payment_intent.succeeded, charge.refunded"
				class="font-mono"
				value={values?.event_types ?? ''}
			/>
			<FieldDescription>Leave empty to get every type. Separate types with commas.</FieldDescription>
		</Field>
		<div><Button type="submit" loading={busy}>Add destination</Button></div>
	</form>
</section>
