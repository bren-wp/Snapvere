// Snapvere by Brendigo
// Build-time identity is retained solely for safe legacy package/update routing.
// Feature availability is independent of the installed edition.
const env = (import.meta as ImportMeta & { readonly env?: { readonly VITE_SNAPVERE_EDITION?: string } }).env;
export const IS_PRO = env?.VITE_SNAPVERE_EDITION === "pro";
export const APP_NAME = IS_PRO ? "Snapvere Pro" : "Snapvere";

export const STUDIO_ENABLED = true;
