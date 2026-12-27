<script lang="ts">
import type { Snippet } from "svelte";
import type { DialogSize } from "#lib/components/ui/dialog/context.js";
import Dialog from "#lib/components/ui/dialog/dialog.svelte";
import type { DrawerDirection } from "#lib/components/ui/drawer/context.js";
import Drawer from "#lib/components/ui/drawer/drawer.svelte";
import { useIsMobile } from "#lib/use-is-mobile.svelte.js";
import { type ResponsiveDialogVariant, setResponsiveDialog } from "./context";

let {
	children,
	open = $bindable(false),
	variant = "default",
	size = "default",
	dismissOnBackdrop = true,
	direction = "bottom",
	dismissible = true,
}: {
	children?: Snippet;
	open?: boolean;
	/** Shared frame treatment, forwarded to whichever surface renders. */
	variant?: ResponsiveDialogVariant;
	/** Desktop (Dialog) only. */
	size?: DialogSize;
	dismissOnBackdrop?: boolean;
	/** Mobile (Drawer) only. */
	direction?: DrawerDirection;
	dismissible?: boolean;
} = $props();

const mobile = useIsMobile();

setResponsiveDialog({
	get isMobile() {
		return mobile.current;
	},
	get variant() {
		return variant;
	},
});
</script>

{#if mobile.current}
	<Drawer bind:open {direction} {dismissible}>
		{@render children?.()}
	</Drawer>
{:else}
	<Dialog bind:open {size} {variant} {dismissOnBackdrop}>
		{@render children?.()}
	</Dialog>
{/if}
