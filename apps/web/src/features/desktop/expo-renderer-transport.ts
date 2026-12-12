import type { ClientTransport } from "@personal-os/client-features/session";
import { currentApiOrigin } from "../../api-origin.js";
import { desktopFetch, isDesktop } from "./bridge.js";

/**
 * The credential transport the Expo-hosted renderer injects into shared features.
 *
 * On the Mac every request crosses Tauri IPC: the native host selects the server, attaches
 * the Keychain session and refuses redirects, so the renderer never holds a credential or
 * fetches the WebView origin. The origin is read at use because the host may select a server
 * other than the bundled default; account-scoped caches must key on the one in use.
 */
export function expoRendererTransport(): ClientTransport {
  if (isDesktop())
    return {
      kind: "desktop-bridge",
      get origin() {
        return currentApiOrigin();
      },
      fetch: desktopFetch,
    };
  return {
    kind: "browser-cookie",
    // Resolved against the page, so a proxied relative base such as "/" is a valid scope origin.
    origin: currentApiOrigin(),
    fetch: window.fetch.bind(window),
  };
}
