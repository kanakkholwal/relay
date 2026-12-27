<script lang="ts">
import { enhance } from '$app/forms';
import StatusIcon from '#lib/components/status-icon.svelte';
import { Alert, AlertDescription } from '#lib/components/ui/alert/index.js';
import { Button } from '#lib/components/ui/button/index.js';
import { CopyButton } from '#lib/components/ui/copy-button/index.js';
import { Field, FieldDescription, FieldError, FieldLabel } from '#lib/components/ui/field/index.js';
import { Input } from '#lib/components/ui/input/index.js';
import {
	ResponsiveDialog,
	ResponsiveDialogContent,
	ResponsiveDialogDescription,
	ResponsiveDialogFooter,
	ResponsiveDialogHeader,
	ResponsiveDialogTitle,
} from '#lib/components/ui/responsive-dialog/index.js';
import { clock, count, duration, plural } from '#lib/format.js';
import { destinationHealth, TONE } from '#lib/status.js';
import type { PageProps } from './$types';

let { data, form }: PageProps = $props();

const WHERE: Record<string, string> = {
	stripe: 'Paste in Developers › Webhooks › Add endpoint.',
	shopify: 'Paste in Settings › Notifications › Webhooks.',
	github: 'Paste in Settings › Webhooks, content type application/json.',
};

const rows = $derived(data.destinations.map((d) => ({ ...d, health: destinationHealth(d) })));
const subsFor = (id: string) => data.subscriptions.filter((s) => s.destination_id === id);
const ingestUrl = (token: string) => `${data.relayUrl}/in/${token}`;

let open = $state(false);
let editId = $state<string | null>(null);
let confirmRemove = $state(false);
let busy = $state(false);

const editing = $derived(editId ? (data.destinations.find((d) => d.id === editId) ?? null) : null);
const errors = $derived(form && 'errors' in form ? (form.errors as Record<string, string>) : {});
// After a failed submit the dialog shows what was typed; otherwise the app's saved values.
const values = $derived.by(() => {
	if (form && 'values' in form && form.values && (form.edit ?? null) === editId) return form.values;
	if (!editing) return { name: '', url: '', sources: data.sources.map((s) => s.id), event_types: '' };
	const subs = subsFor(editing.id);
	return {
		name: editing.name,
		url: editing.url,
		sources: subs.map((s) => s.source_id),
		event_types: subs[0]?.event_types?.join(', ') ?? '',
	};
});
const done = $derived.by(() => {
	if (!form) return null;
	if ('created' in form)
		return `${form.created} added. Verify Relay's webhook-signature header with its signing secret.`;
	if ('updated' in form) return `${form.updated} saved. Events still waiting go to the new settings.`;
	if ('removed' in form) return `${form.removed} removed. Its delivered history stays on each event.`;
	return null;
});

function openApp(id: string | null) {
	editId = id;
	confirmRemove = false;
	form = null;
	open = true;
}
const waitingFor = (d: { sending: number; retrying: number; needs: number }) => d.sending + d.retrying + d.needs;
</script>

<svelte:head><title>Connections · Relay</title></svelte:head>

<div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
	<h1 class="text-xl font-semibold tracking-tight">Connections</h1>
	<p class="text-muted-foreground">
		Senders post to Relay. Each app gets its own lane, so one slow app never holds up another.
	</p>
</div>

{#if done}
	<Alert variant="success" class="mt-4 max-w-2xl"
		><AlertDescription><p>{done}</p></AlertDescription></Alert
	>
{:else if errors.form && !open}
	<Alert variant="destructive" class="mt-4 max-w-2xl"
		><AlertDescription><p>{errors.form}</p></AlertDescription></Alert
	>
{/if}

<div class="mt-6 grid gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
	<section aria-labelledby="senders-title" class="min-w-0">
		<h2 id="senders-title" class="text-base font-semibold">Senders</h2>
		<p class="mt-1 text-[13px] text-muted-foreground">
			Point each sender's webhook at its URL. The token in it is the key.
		</p>
		<ul class="mt-3 divide-y divide-border rounded-md bg-card">
			{#each data.sources as s (s.id)}
				<li class="flex flex-col gap-1 px-4 py-3">
					<div class="flex items-center justify-between gap-3">
						<span class="font-semibold"
							>{s.name}
							<span class="ml-2 text-[13px] font-normal text-muted-foreground">
								{s.events_24h
									? `${count(s.events_24h)} in 24h`
									: s.last_received_at
										? `last ${clock(s.last_received_at, data.tz, data.now)}`
										: 'nothing yet'}
							</span></span
						>
						<CopyButton text={ingestUrl(s.token)} label="Copy URL" />
					</div>
					<code class="truncate font-mono text-xs text-muted-foreground" title={ingestUrl(s.token)}
						>{ingestUrl(s.token)}</code
					>
					<p class="text-[13px] text-muted-foreground">{WHERE[s.kind]}</p>
				</li>
			{/each}
		</ul>
	</section>

	<section aria-labelledby="apps-title" class="min-w-0">
		<div class="flex items-center justify-between gap-3">
			<h2 id="apps-title" class="text-base font-semibold">Apps</h2>
			<Button size="sm" onclick={() => openApp(null)}>Add app</Button>
		</div>
		{#if rows.length === 0}
			<p class="mt-3 max-w-xl text-muted-foreground">
				No apps yet. Events are stored, but they go nowhere until you add the app that should get them.
			</p>
		{:else}
			<ul class="mt-3 divide-y divide-border rounded-md bg-card">
				{#each rows as dest (dest.id)}
					<li class="flex flex-col gap-1 px-4 py-3">
						<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
							<span class="font-semibold">{dest.name}</span>
							<span class="inline-flex items-center gap-1.5 {TONE[dest.health.kind]}">
								<StatusIcon kind={dest.health.kind} />
								<span class={dest.health.kind === 'needs' ? 'font-medium' : ''}>{dest.health.label}</span>
								{#if dest.health.since}
									<span class="text-muted-foreground">since {clock(dest.health.since, data.tz, data.now)}</span>
								{/if}
							</span>
							<span class="ml-auto flex items-center gap-1">
								{#if dest.disabled_at !== null}
									<form method="POST" action="?/enable" {@attach enhance()}>
										<input type="hidden" name="id" value={dest.id}>
										<Button type="submit" size="sm" variant="secondary">Re-enable</Button>
									</form>
								{/if}
								<Button size="sm" variant="ghost" onclick={() => openApp(dest.id)}>Edit</Button>
							</span>
						</div>
						<code class="truncate font-mono text-xs text-muted-foreground" title={dest.url}>{dest.url}</code>
						<p class="text-[13px] text-muted-foreground">
							{#each subsFor(dest.id) as sub, i (sub.source_name)}
								{i > 0 ? ' · ' : ''}{sub.source_name}: {sub.event_types ? sub.event_types.join(', ') : 'every event'}
							{/each}
						</p>
						<p class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
							<span><span class="num text-foreground">{count(dest.delivered_24h)}</span> delivered in 24h</span>
							<span
								>{dest.last_delivered_at
									? `last ${clock(dest.last_delivered_at, data.tz, data.now)}`
									: 'nothing delivered yet'}</span
							>
							<span>retries for {duration(dest.retry_window_ms)}, then asks you</span>
							<span class="flex items-center gap-1"
								>Signing secret <CopyButton text={dest.signing_secret} label="Copy" /></span
							>
						</p>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<ResponsiveDialog bind:open>
	<ResponsiveDialogContent>
		<ResponsiveDialogHeader>
			<ResponsiveDialogTitle>{editing ? `Edit ${editing.name}` : 'Add an app'}</ResponsiveDialogTitle>
			<ResponsiveDialogDescription>
				{editing
					? 'Changes apply to events still waiting and to new ones.'
					: 'New events from the senders you pick go here. Events that arrived earlier do not.'}
			</ResponsiveDialogDescription>
		</ResponsiveDialogHeader>

		{#if errors.form}
			<Alert variant="destructive"
				><AlertDescription><p>{errors.form}</p></AlertDescription></Alert
			>
		{/if}

		{#if confirmRemove && editing}
			<div class="flex flex-col gap-3 rounded-md bg-destructive-soft px-4 py-3" role="alert">
				<p>
					Remove {editing.name}?
					{#if waitingFor(editing)}
						{plural(waitingFor(editing), 'delivery', 'deliveries')} still waiting for it are dropped; the events stay in
						Relay.
					{:else}
						Nothing is waiting for it.
					{/if}
					Delivered history stays on each event.
				</p>
				<form
					method="POST"
					action="?/remove"
					class="flex flex-wrap gap-2"
					{@attach enhance(() => {
						busy = true;
						return async ({ result, update }) => {
							await update();
							busy = false;
							if (result.type === 'success') open = false;
						};
					})}
				>
					<input type="hidden" name="id" value={editing.id}>
					<Button type="submit" variant="destructive" loading={busy}>Remove {editing.name}</Button>
					<Button type="button" variant="ghost" onclick={() => (confirmRemove = false)}>Keep it</Button>
				</form>
			</div>
		{:else}
			<form
				method="POST"
				action={editing ? '?/update' : '?/create'}
				id="app-form"
				class="flex flex-col gap-4 pt-3"
				{@attach enhance(() => {
					busy = true;
					return async ({ result, update }) => {
						await update({ reset: false });
						busy = false;
						if (result.type === 'success') open = false;
					};
				})}
			>
				{#if editing}
					<input type="hidden" name="id" value={editing.id}>
				{/if}
				<Field>
					<FieldLabel for="name">Name</FieldLabel>
					<Input
						id="name"
						name="name"
						placeholder="e.g. Orders app"
						value={values.name}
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
						value={values.url}
						aria-invalid={!!errors.url || undefined}
					/>
					{#if errors.url}
						<FieldError>{errors.url}</FieldError>
					{/if}
				</Field>
				<fieldset class="flex flex-col gap-1">
					<legend class="mb-1 font-medium">Senders</legend>
					{#each data.sources as source (source.id)}
						<label class="flex min-h-8 items-center gap-2 pointer-coarse:min-h-[44px]">
							<input
								type="checkbox"
								name="sources"
								value={source.id}
								checked={values.sources.includes(source.id)}
								class="size-4 accent-primary"
							>
							{source.name}
						</label>
					{/each}
					{#if errors.sources}
						<p role="alert" class="text-[13px] text-destructive-strong">{errors.sources}</p>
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
						value={values.event_types}
					/>
					<FieldDescription>Leave empty to get every type. Separate types with commas.</FieldDescription>
				</Field>
			</form>
		{/if}

		{#if !confirmRemove}
			<ResponsiveDialogFooter class="sm:justify-between">
				{#if editing}
					<Button variant="ghost" class="text-destructive-strong" onclick={() => (confirmRemove = true)}>
						Remove app
					</Button>
				{/if}
				<div class="flex flex-col-reverse gap-2 sm:ml-auto sm:flex-row">
					<Button variant="secondary" onclick={() => (open = false)}>Cancel</Button>
					<Button type="submit" form="app-form" loading={busy}>{editing ? 'Save changes' : 'Add app'}</Button>
				</div>
			</ResponsiveDialogFooter>
		{/if}
	</ResponsiveDialogContent>
</ResponsiveDialog>
