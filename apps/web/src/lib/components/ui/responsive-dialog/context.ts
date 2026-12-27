import { createContext } from "svelte";
import type { DialogVariant } from "#lib/components/ui/dialog/context.js";

export type { DialogVariant as ResponsiveDialogVariant } from "#lib/components/ui/dialog/context.js";

export type ResponsiveDialogContext = {
	readonly isMobile: boolean;
	readonly variant: DialogVariant;
};

export const [getResponsiveDialog, setResponsiveDialog] =
	createContext<ResponsiveDialogContext>();
