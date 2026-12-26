<script lang="ts">
import '@fontsource-variable/ibm-plex-sans';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './layout.css';
import './theme.css';
import { goto, invalidateAll } from '$app/navigation';
import { page } from '$app/state';
import favicon from '#lib/assets/favicon.svg';
import StatusIcon from '#lib/components/status-icon.svelte';
import { clock, count } from '#lib/format.js';
import type { LayoutProps } from './$types';

let { children, data }: LayoutProps = $props();

const nav = [
	{ href: '/', label: 'Overview' },
	{ href: '/events', label: 'Events' },
	{ href: '/replay', label: 'Replay' },
	{ href: '/destinations', label: 'Destinations' },
	{ href: '/playground', label: 'Playground' },
];
const current = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
const band = $derived(data.alerts);

// Times render on the server in the viewer's zone once the browser has told it which one that is.
$effect(() => {
	const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
	if (!document.cookie.includes(`tz=${tz}`))
		// biome-ignore lint/suspicious/noDocumentCookie: one non-secret cookie; cookieStore is missing in older Safari.
		document.cookie = `tz=${tz}; path=/; max-age=31536000; samesite=lax`;
});

/**
 * Decision (product): pages refresh themselves every few seconds while visible, so an outage and its
 * recovery play out on screen without Riya pressing reload. Paused in background tabs.
 */
$effect(() => {
	if (page.url.pathname === '/login') return;
	const every = page.url.pathname.startsWith('/playground') ? 2000 : 4000;
	let busy = false;
	const timer = setInterval(async () => {
		if (document.visibilityState !== 'visible' || busy) return;
		busy = true;
		await invalidateAll().finally(() => {
			busy = false;
		});
	}, every);
	return () => clearInterval(timer);
});

// `g` then a letter jumps between pages; `/` focuses the page's search when it has one.
let pendingG = false;
function onKey(e: KeyboardEvent) {
	const target = e.target as HTMLElement;
	if (e.metaKey || e.ctrlKey || e.altKey || target.closest('input, textarea, select, [contenteditable]')) return;
	if (e.key === '/') {
		const search = document.querySelector<HTMLInputElement>('[data-search]');
		if (search) {
			e.preventDefault();
			search.focus();
		}
		return;
	}
	if (pendingG) {
		pendingG = false;
		const to = { o: '/', e: '/events', r: '/replay', d: '/destinations', p: '/playground' }[e.key];
		if (to) goto(to);
		return;
	}
	if (e.key === 'g') {
		pendingG = true;
		setTimeout(() => (pendingG = false), 1200);
	}
}
</script>

<svelte:window onkeydown={onKey} />

<svelte:head>
	<link rel="icon" href={favicon}>
	<title>Relay</title>
</svelte:head>

<a href="#main" class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50">Skip to content</a>

<header class="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
	<div class="mx-auto flex h-11 max-w-6xl items-center gap-4 px-4 sm:gap-6">
		<a href="/" class="shrink-0 font-semibold tracking-tight">Relay</a>
		{#if page.url.pathname !== '/login'}
			<nav class="scrollbar-none -mr-4 flex gap-1 overflow-x-auto pr-4" aria-label="Main">
				{#each nav as item (item.href)}
					<a
						href={item.href}
						aria-current={current(item.href) ? 'page' : undefined}
						class="shrink-0 rounded-sm px-2 py-1 text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
					>
						{item.label}
					</a>
				{/each}
			</nav>
		{/if}
	</div>

	{#if band && (band.open.length || band.disabled.length || band.needs)}
		<div class="border-t border-border" role="status" aria-live="polite">
			<div class="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-2 text-[13px] sm:flex-row sm:flex-wrap sm:gap-x-6">
				{#each band.open as o (o.destination_name)}
					<p class="flex items-start gap-1.5 text-warning-strong">
						<StatusIcon kind="retrying" />
						<span>
							<span class="font-medium">{o.destination_name} not responding</span>
							since {clock(o.since, data.tz)} · holding <span class="num">{count(o.held)}</span>
							<span class="text-muted-foreground">· they go out on their own once it answers</span>
						</span>
					</p>
				{/each}
				{#each band.disabled as name (name)}
					<a href="/destinations" class="flex items-start gap-1.5 text-destructive-strong hover:underline">
						<StatusIcon kind="needs" />
						<span><span class="font-medium">{name} disabled</span> after it answered 410 Gone · re-enable it</span>
					</a>
				{/each}
				{#if band.needs}
					<a href="/#needs" class="flex items-start gap-1.5 text-destructive-strong hover:underline">
						<StatusIcon kind="needs" />
						<span
							><span class="num font-medium">{count(band.needs)}</span>
							{band.needs === 1 ? 'delivery needs' : 'deliveries need'} you: retries ran out</span
						>
					</a>
				{/if}
			</div>
		</div>
	{/if}
</header>

<main id="main" class="mx-auto max-w-6xl px-4 py-5 pb-16">
	{@render children()}
</main>
