import { hostedServer, isDesktop } from "./features/desktop/bridge.js";

export function apiBaseUrl(configuredBaseUrl: string | undefined, desktop: boolean) {
  if (desktop) return hostedServer;
  return configuredBaseUrl || window.location.origin;
}

/** The API server this renderer talks to; part of every account-scoped cache key. */
export function currentApiOrigin() {
  return new URL(apiBaseUrl(import.meta.env.VITE_API_BASE_URL, isDesktop())).origin;
}
