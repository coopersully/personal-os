import "./styles.css";

export { expoRendererTransport } from "./features/desktop/expo-renderer-transport.js";

import { type ReactNode, useMemo } from "react";
import { createPath, Router, type To } from "react-router-dom";
import { type ExpoWorkspace, ExpoWorkspaceContext } from "./components/expo-workspace.js";
import { TooltipProvider } from "./components/ui/tooltip.js";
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

/**
 * The router and tooltip context that web components and renderer hooks inside Expo routes still
 * need when the Expo-native shell (NOH-140) renders without the web shell. Expo Router stays the
 * only history owner: `location` is the location Expo shows, and every renderer navigation is
 * handed to `navigate` instead of touching the browser history.
 */
export function RendererContext({
  location,
  navigate,
  children,
}: {
  location: string;
  navigate: (href: string, options: { replace: boolean }) => void;
  children: ReactNode;
}) {
  const navigator = useMemo(() => {
    const href = (to: To) => (typeof to === "string" ? to : createPath(to));
    return {
      createHref: href,
      go: (delta: number) => window.history.go(delta),
      push: (to: To) => navigate(href(to), { replace: false }),
      replace: (to: To) => navigate(href(to), { replace: true }),
    };
  }, [navigate]);
  return (
    <Router location={location} navigator={navigator}>
      <TooltipProvider>{children}</TooltipProvider>
    </Router>
  );
}

export {
  Link as RendererLink,
  useLocation as useRendererLocation,
  useNavigate as useRendererNavigate,
} from "react-router-dom";

export { FinanceWorkspaceAccess } from "./features/finances/workspace-access.js";
