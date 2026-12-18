import "./styles.css";

export { expoRendererTransport } from "./features/desktop/expo-renderer-transport.js";

import type { QueryClient } from "@tanstack/react-query";
import { type ExpoWorkspace, ExpoWorkspaceContext } from "./components/expo-workspace.js";
import type { RendererLocation } from "./renderer.js";
import { createWebQueryClient, prepareWebDocument, WebRoot } from "./web-root.js";

// The Mac app's server settings and startup update gate, embedded by the Expo shell (NOH-300).
export { DesktopServerSettings, DesktopStartupHold } from "./features/desktop/expo-desktop.js";
export { createWebQueryClient };

// The Expo web target owns the document; apply the same pre-paint classes as the Vite entry.
prepareWebDocument();
if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window) && "serviceWorker" in navigator) {
  // A developer can serve the export and Metro on the same origin. Retire only our export worker.
  void navigator.serviceWorker
    .getRegistrations()
    .then(async (registrations) => {
      for (const registration of registrations) {
        const worker = registration.active ?? registration.waiting ?? registration.installing;
        if (worker && new URL(worker.scriptURL).pathname === "/expo-sw.js")
          await registration.unregister();
      }
      if ("caches" in window) {
        for (const name of await caches.keys()) {
          if (name.startsWith("nohmi-expo-shell-")) await caches.delete(name);
        }
      }
    })
    .catch(() => {});
}

/**
 * Renders the web UI inside the Expo project's web target. Not used by the Vite PWA. With
 * `router`, the web UI follows a location Expo Router owns (the Expo-native shell's fallback);
 * without it, the web UI owns the browser history itself (the compatibility host).
 */
export function ExpoWebHost({
  workspace = null,
  router,
  queryClient,
}: {
  workspace?: ExpoWorkspace | null;
  router?: RendererLocation;
  queryClient?: QueryClient;
} = {}) {
  return (
    <ExpoWorkspaceContext.Provider value={workspace}>
      <WebRoot router={router} queryClient={queryClient} />
    </ExpoWorkspaceContext.Provider>
  );
}

// The renderer hooks and context live in the light entry; re-exported for existing callers.
export {
  FinanceWorkspaceAccess,
  RendererContext,
  RendererLink,
  useRendererLocation,
  useRendererNavigate,
} from "./renderer.js";
