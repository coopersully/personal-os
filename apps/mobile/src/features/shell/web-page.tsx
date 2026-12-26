import type { User } from "@personal-os/domain";
import { useUnstableGlobalHref } from "expo-router";
import { createContext, type RefObject, useContext, useMemo, useState } from "react";
import type { WebHostModule } from "../../navigation/web-host-loader";
import type { WrittenLocation } from "./gate";
import { shellNavigate } from "./navigate";
import { SessionChecking } from "./session-screens";
import { useWebHost } from "./use-web-host";

/** The web host's own cache; opaque here, cleared whenever the account it served ends. */
export type WebCache = { clear(): void };

/** Holds the one web cache of the open account, across the web pages it visits. */
export const WebCacheContext = createContext<RefObject<WebCache | null>>({ current: null });

/** The location Expo Router shows (path, query and fragment), without route path params. */
export function useShellLocation(): WrittenLocation {
  const href = useUnstableGlobalHref();
  return useMemo(() => {
    const url = new URL(href || "/", "https://nohmi.invalid");
    return { pathname: url.pathname, search: url.search, hash: url.hash };
  }, [href]);
}

/** Every web page navigation goes through Expo Router, the only history owner. */
export const webNavigate = (href: string, { replace }: { replace: boolean }) =>
  shellNavigate(href, { replace });

function LoadedWebPage({ host, user }: { host: WebHostModule; user: User | undefined }) {
  const cache = useContext(WebCacheContext);
  const [client] = useState(() => {
    cache.current ??= host.createWebQueryClient();
    return cache.current;
  });
  const { pathname, search, hash = "" } = useShellLocation();
  return (
    <host.ExpoWebHost
      {...(user ? { user } : {})}
      router={{ location: `${pathname}${search}${hash}`, navigate: webNavigate }}
      queryClient={client}
    />
  );
}

/**
 * The open location drawn by the web host, for the pages Expo has no screen for. It stays out of
 * the Expo route bundles and shares one history with them. The spinner while it loads is
 * deliberately not a Suspense fallback: React would hold the reveal back for its 300 ms fallback
 * throttle even after the chunk arrived.
 */
export function WebPage({ user }: { user?: User | undefined }) {
  const host = useWebHost();
  return host ? <LoadedWebPage host={host} user={user} /> : <SessionChecking />;
}
