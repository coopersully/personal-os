import "./styles.css";

export { expoRendererTransport } from "./features/desktop/expo-renderer-transport.js";

import { type ExpoWorkspace, ExpoWorkspaceContext } from "./components/expo-workspace.js";
import { prepareWebDocument, WebRoot } from "./web-root.js";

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

/** Renders the web UI inside the Expo project's web target. Not used by the Vite PWA. */
export function ExpoWebHost({ workspace = null }: { workspace?: ExpoWorkspace | null } = {}) {
  return (
    <ExpoWorkspaceContext.Provider value={workspace}>
      <WebRoot />
    </ExpoWorkspaceContext.Provider>
  );
}

export {
  Link as RendererLink,
  useLocation as useRendererLocation,
  useNavigate as useRendererNavigate,
} from "react-router-dom";

export { FinanceWorkspaceAccess } from "./features/finances/workspace-access.js";
