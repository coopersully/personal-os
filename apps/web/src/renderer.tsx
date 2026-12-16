import "./styles.css";

import { type ReactNode, useContext, useMemo } from "react";
import { createPath, Router, type To } from "react-router-dom";
import { TooltipProvider } from "./components/ui/tooltip.js";
import { WorkspaceHeaderSlotContext } from "./components/workspace-layout.js";

/**
 * The light web entry for the Expo-native shell (NOH-140): the web CSS, the controlled router
 * and tooltip context, and the renderer hooks that Expo routes use. It never imports the web
 * shell (`web-root`/`app.tsx`); that loads only through `./expo-host` when a route needs it.
 */

/** Where a controlled web renderer is, and how its navigations reach the history owner. */
export type RendererLocation = {
  location: string;
  navigate: (href: string, options: { replace: boolean }) => void;
};

/** A React Router navigator that hands every navigation to `navigate` (Expo Router). */
export function useControlledNavigator(navigate: RendererLocation["navigate"]) {
  return useMemo(() => {
    const href = (to: To) => (typeof to === "string" ? to : createPath(to));
    return {
      createHref: href,
      go: (delta: number) => window.history.go(delta),
      push: (to: To) => navigate(href(to), { replace: false }),
      replace: (to: To) => navigate(href(to), { replace: true }),
    };
  }, [navigate]);
}

/** A router over a location someone else owns; it never writes browser history itself. */
export function ControlledRouter({
  location,
  navigate,
  children,
}: RendererLocation & { children: ReactNode }) {
  const navigator = useControlledNavigator(navigate);
  return (
    <Router location={location} navigator={navigator}>
      {children}
    </Router>
  );
}

/**
 * The router and tooltip context that web components and renderer hooks inside Expo routes still
 * need when the Expo-native shell renders without the web shell. Expo Router stays the only
 * history owner: `location` is the location Expo shows, and every renderer navigation is handed
 * to `navigate` instead of touching the browser history.
 */
export function RendererContext({
  location,
  navigate,
  children,
}: RendererLocation & { children: ReactNode }) {
  return (
    <ControlledRouter location={location} navigate={navigate}>
      <TooltipProvider>{children}</TooltipProvider>
    </ControlledRouter>
  );
}

export {
  Link as RendererLink,
  useLocation as useRendererLocation,
  useNavigate as useRendererNavigate,
} from "react-router-dom";

export { FinanceWorkspaceAccess } from "./features/finances/workspace-access.js";

/** The compatibility frame supplies a page title and an adjacent controls slot.
 * A standalone Expo frame supplies only the workspace toolbar. */
export function useRendererPageHeader() {
  return useContext(WorkspaceHeaderSlotContext) !== undefined;
}
export { WorkspaceHeaderControls as RendererHeaderControls } from "./components/workspace-header-controls.js";
