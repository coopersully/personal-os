import { desktopServerOrigin, hostedServer, isDesktop } from "./features/desktop/bridge.js";

export function apiBaseUrl(configuredBaseUrl: string | undefined, desktop: boolean) {
  if (desktop) return hostedServer;
  return configuredBaseUrl || window.location.origin;
}

/** The API server this renderer talks to; part of every account-scoped cache key. */
export function currentApiOrigin() {
  // The Mac host may select another server than the bundled default; scope by the one in use.
  const desktop = isDesktop();
  const selected = desktop ? desktopServerOrigin() : null;
  // A relative base (the e2e Vite proxy uses "/") resolves against the page's own origin.
  const base = apiBaseUrl(import.meta.env.VITE_API_BASE_URL, desktop);
  return selected ?? new URL(base, window.location.origin).origin;
}
