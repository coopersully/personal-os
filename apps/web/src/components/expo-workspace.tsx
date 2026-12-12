import type { User } from "@personal-os/domain";
import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

export type ExpoWorkspace = {
  owns: (pathname: string, search: string) => boolean;
  pathname: string;
  wrap: (user: User, content: ReactNode) => ReactNode;
  render: (active: boolean) => ReactNode;
  manager: () => ReactNode;
  onSignedOut: () => void;
  enter: (href: string) => void;
};

export const ExpoWorkspaceContext = createContext<ExpoWorkspace | null>(null);

/** The compatibility shell keeps its chrome and auth gates while Expo owns selected route bodies. */
export function useExpoWorkspace() {
  const workspace = useContext(ExpoWorkspaceContext);
  const location = useLocation();
  const navigation = useNavigationType();
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  const owned = workspace?.owns(pathname, location.search);
  const expoPath = workspace?.pathname;
  useEffect(() => {
    if (!expoPath || expoPath === pathname) return;
    // Expo publishes the active route before committing its browser history entry.
    // Notify BrowserRouter once that entry exists without rewriting Expo's history state.
    const frame = requestAnimationFrame(() => {
      if (window.location.pathname === expoPath) {
        window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [expoPath, pathname]);
  const enter = workspace?.enter;
  const adoptedKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    // The compatibility router already wrote this history entry. Adopt it into the Expo
    // navigator without another document load so unsent manager drafts stay in memory.
    if (adoptedKey.current === location.key) return;
    adoptedKey.current = location.key;
    if (owned && navigation !== "POP" && workspace?.pathname !== pathname) {
      enter?.(pathname + location.search + location.hash);
    }
  }, [
    owned,
    navigation,
    pathname,
    location.key,
    location.search,
    location.hash,
    workspace?.pathname,
    enter,
  ]);
  return (
    workspace && {
      workspace,
      owned: Boolean(owned),
      active: Boolean(owned && workspace.pathname === pathname),
    }
  );
}
