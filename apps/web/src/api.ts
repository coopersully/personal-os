import { ApiClientError, createApiClient } from "@personal-os/api-client";
import type { ClientTransport } from "@personal-os/client-features/session";

import { apiBaseUrl, currentApiOrigin } from "./api-origin.js";
import { desktopFetch, isDesktop } from "./features/desktop/bridge.js";

export { apiBaseUrl };

// Older desktop builds stored tokens in web storage. Require a fresh Keychain-backed sign-in.
if (isDesktop()) localStorage.removeItem("personal-os.desktop-session");

// The desktop transport resolves the selected server and attaches Keychain credentials.
// Never persist or pass a human session token through the renderer.
export const api = createApiClient({
  baseUrl: apiBaseUrl(import.meta.env.VITE_API_BASE_URL, isDesktop()),
  ...(isDesktop()
    ? { fetch: desktopFetch }
    : import.meta.env.DEV
      ? {
          fetch: async (...args: Parameters<typeof fetch>) => {
            const { settingsDataPreviewFetch } = await import(
              "./features/settings/dev/data-state-preview"
            );
            return settingsDataPreviewFetch(...args);
          },
        }
      : {}),
});

/**
 * The credential transport this renderer injects into shared features: the browser's
 * HttpOnly cookie, or on the Mac the native bridge that attaches Keychain credentials.
 */
export function apiTransport(): ClientTransport {
  const desktop = isDesktop();
  return {
    kind: desktop ? "desktop-bridge" : "browser-cookie",
    // Read at use: the Mac host resolves its selected server on the first bridged request.
    get origin() {
      return currentApiOrigin();
    },
    fetch: desktop ? desktopFetch : (input, init) => globalThis.fetch(input, init),
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiClientError && error.status === 401;
}
