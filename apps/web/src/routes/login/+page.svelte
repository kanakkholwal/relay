<script lang="ts">
import { enhance } from '$app/forms';
import { Button } from '#lib/components/ui/button/index.js';
import { Field, FieldDescription, FieldError, FieldLabel } from '#lib/components/ui/field/index.js';
import { Input } from '#lib/components/ui/input/index.js';
import type { PageProps } from './$types';

let { form }: PageProps = $props();
let busy = $state(false);
</script>

<svelte:head><title>Sign in · Relay</title></svelte:head>

<form
	method="POST"
	class="mx-auto mt-16 flex max-w-xs flex-col gap-4"
	{@attach enhance(() => {
		busy = true;
		return async ({ update }) => {
			await update();
			busy = false;
		};
	})}
>
	<div>
		<h1 class="text-xl font-semibold tracking-tight">Sign in to Relay</h1>
		<p class="mt-1 text-muted-foreground">Holds webhooks from Stripe, Shopify and GitHub until your apps take them.</p>
	</div>
	<Field>
		<FieldLabel for="password">Demo password</FieldLabel>
		<Input
			id="password"
			name="password"
			type="password"
			autocomplete="current-password"
			required
			aria-invalid={form?.wrong || undefined}
		/>
		{#if form?.wrong}
			<FieldError>That password is not right. It is in the README and the submission message.</FieldError>
		{:else}
			<FieldDescription>In the submission message and the README.</FieldDescription>
		{/if}
	</Field>
	<Button type="submit" loading={busy}>Sign in</Button>
</form>
