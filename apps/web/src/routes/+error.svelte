<script lang="ts">
import { page } from '$app/state';
</script>

<svelte:head><title>{page.status} · Relay</title></svelte:head>

<div class="max-w-prose py-16">
	<p class="font-mono text-sm text-muted-foreground">HTTP {page.status}</p>
	<h1 class="mt-2 text-xl font-semibold">{page.error?.message ?? 'Something went wrong.'}</h1>
	<p class="mt-3 text-muted-foreground">
		Events keep arriving and delivering while this page is broken; only the view failed.
	</p>
	<a href={page.url.pathname} class="mt-6 inline-block text-primary underline-offset-4 hover:underline"
		>Reload this page</a
	>
</div>
