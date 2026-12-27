<script lang="ts">
import type { Snippet } from "svelte";
import DialogClose from "#lib/components/ui/dialog/dialog-close.svelte";
import DrawerClose from "#lib/components/ui/drawer/drawer-close.svelte";
import { getResponsiveDialog } from "./context";

let { children, class: classProp }: { children?: Snippet; class?: string } = $props();

const dialog = getResponsiveDialog();
</script>

{#if dialog.isMobile}
	<DrawerClose class={classProp}>
		{#if children}{@render children()}{/if}
	</DrawerClose>
{:else}
	<DialogClose class={classProp}>
		{#if children}{@render children()}{/if}
	</DialogClose>
{/if}
