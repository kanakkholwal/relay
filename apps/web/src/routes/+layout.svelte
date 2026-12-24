<script lang="ts">
import '@fontsource-variable/ibm-plex-sans';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './layout.css';
import './theme.css';
import { page } from '$app/state';
import favicon from '#lib/assets/favicon.svg';
import type { LayoutProps } from './$types';

let { children }: LayoutProps = $props();

const nav = [{ href: '/events', label: 'Events' }];
</script>

<svelte:head>
	<link rel="icon" href={favicon}>
	<title>Relay</title>
</svelte:head>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50">Skip to content</a>

<header class="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
	<div class="mx-auto flex h-11 max-w-6xl items-center gap-6 px-4">
		<a href="/" class="font-semibold tracking-tight">Relay</a>
		<nav class="flex gap-1" aria-label="Main">
			{#each nav as item (item.href)}
				<a
					href={item.href}
					aria-current={page.url.pathname.startsWith(item.href) ? 'page' : undefined}
					class="rounded-sm px-2 py-1 text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:bg-muted"
				>
					{item.label}
				</a>
			{/each}
		</nav>
	</div>
</header>

<main id="main" class="mx-auto max-w-6xl px-4 py-5">
	{@render children()}
</main>
