import "./styles.css";

import type { User } from "@personal-os/domain";
import type { QueryClient } from "@tanstack/react-query";
import { createWebQueryClient } from "./lib/web-query-client.js";
import type { RendererLocation } from "./renderer.js";
import { prepareWebDocument } from "./web-document.js";
import { WebRoot } from "./web-root.js";

// The Mac app's server settings and startup update gate, embedded by the Expo shell (NOH-300).
export { DesktopServerSettings, DesktopStartupHold } from "./features/desktop/expo-desktop.js";
export { createWebQueryClient };

// The Expo web target owns the document; apply the pre-paint classes.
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
 * Renders the web pages inside the Expo project's web target. With `router`, they follow the
 * location Expo Router owns; without it, a Mac app overlay window owns its location.
 */
export function ExpoWebHost({
  router,
  queryClient,
  user,
}: {
  router?: RendererLocation;
  queryClient?: QueryClient;
  user?: User;
} = {}) {
  return <WebRoot router={router} queryClient={queryClient} user={user} />;
}
