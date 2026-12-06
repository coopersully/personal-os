import { Navigator, Slot } from "expo-router";
import { lazy, Suspense, useState } from "react";
import { ExpoBrowserShell } from "../features/shell/browser-shell";
import { expoNativeShell } from "../features/shell/flag";
import { RoutePreload } from "../features/shell/route-preload";
import { dispatch, type ExpoDispatch } from "../navigation/dispatch";
import { loadWebHost } from "../navigation/web-host-loader";

// The compatibility host renders the whole web shell; it loads only when the shell is off.
const CompatWebHost = lazy(async () => {
  const [compat, host] = await Promise.all([
    import("../navigation/compat-web-host"),
    loadWebHost(),
  ]);
  const Compat = compat.default;
  return { default: () => <Compat host={host} /> };
});

/**
 * The Expo-native browser shell's entry (NOH-140): with the flag on (the default) and outside the
 * Mac app, every document opens in the shell, which loads the web host on demand for locations
 * Expo does not own. The entry location first goes through the central dispatch, so a legacy
 * link becomes canonical and an invalid one recovers with its notice.
 */
function nativeShellEntry(enabled: boolean): ExpoDispatch | null {
  if (!enabled || "__TAURI_INTERNALS__" in window) return null;
  return dispatch(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

export default function WebRootLayout({
  nativeShell = expoNativeShell,
}: {
  nativeShell?: boolean;
}) {
  // Decided once per document: one history owner (Expo Router) serves it throughout.
  const [entry] = useState(() => nativeShellEntry(nativeShell));
  return (
    <Navigator>
      {entry ? (
        <>
          {entry.owner === "expo" ? <RoutePreload /> : null}
          <ExpoBrowserShell entry={entry}>
            <Slot />
          </ExpoBrowserShell>
        </>
      ) : (
        <Suspense fallback={null}>
          <CompatWebHost />
        </Suspense>
      )}
    </Navigator>
  );
}
