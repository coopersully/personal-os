import { useQueryClient } from "@tanstack/react-query";
import { type PropsWithChildren, useEffect, useState } from "react";
import { loadedWebHost, loadWebHost, type WebHostModule } from "../../navigation/web-host-loader";
import { desktopOverlayWindow, followDesktopChanges, isDesktopHost } from "./desktop-host";

/**
 * The web host for a Mac app control, loaded on first use (never statically, so it stays one
 * lazy chunk). A failed load reaches the error boundary, as the shell's web fallback does.
 */
function useWebHost(): WebHostModule | null {
  const [host, setHost] = useState(loadedWebHost);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (host) return;
    let current = true;
    loadWebHost().then(
      (loaded) => current && setHost(() => loaded),
      (error: unknown) => current && setFailure(() => error),
    );
    return () => {
      current = false;
    };
  }, [host]);
  if (failure) throw failure;
  return host;
}

function LoadedStartupHold({ children }: PropsWithChildren) {
  const host = useWebHost();
  // The web host is part of the packaged app, so the wait is brief and draws nothing.
  return host ? <host.DesktopStartupHold>{children}</host.DesktopStartupHold> : null;
}

/**
 * In the Mac app, holds the shell behind the native startup update gate (the Vite renderer's
 * `DesktopStartupGate`), so a blocking update finishes before an account opens. Elsewhere it
 * renders `children` unchanged.
 */
export function DesktopStartup({ children }: PropsWithChildren) {
  return isDesktopHost() ? <LoadedStartupHold>{children}</LoadedStartupHold> : children;
}

function LoadedServerSettings() {
  const host = useWebHost();
  return host ? <host.DesktopServerSettings /> : null;
}

/**
 * The Mac app's server settings (hosted nohmi or a custom server) for the signed-out and
 * recovery screens, as the web sign-in shows them; nothing in a browser.
 */
export function DesktopServerSettings() {
  return isDesktopHost() ? <LoadedServerSettings /> : null;
}

/**
 * Quick access and the ritual card (`index.html#pet`, `index.html#ritual`): the web host draws
 * them with their own router and toaster, outside the shell's frame and session gates.
 */
export function DesktopOverlay() {
  const host = useWebHost();
  return host ? <host.ExpoWebHost /> : null;
}

/** Re-reads the account's open pages after the Mac app completes an item outside them. */
export function DesktopChanges() {
  const client = useQueryClient();
  useEffect(() => followDesktopChanges(() => void client.invalidateQueries()), [client]);
  return null;
}

export { desktopOverlayWindow };
