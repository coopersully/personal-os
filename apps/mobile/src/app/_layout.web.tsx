import { Navigator } from "expo-router";
import { lazy, Suspense, useState } from "react";
import { ExpoBrowserShell } from "../features/shell/browser-shell";
import { openLinksInSystemBrowser } from "../features/shell/desktop-links";
import {
  DesktopOverlay,
  DesktopStartup,
  desktopOverlayWindow,
} from "../features/shell/desktop-window";
import { expoNativeShell } from "../features/shell/flag";
import { RoutePreload } from "../features/shell/route-preload";
import { dispatch, type ExpoDispatch } from "../navigation/dispatch";
import { leaveFirstPageOnBack } from "../navigation/web-back";
import { loadWebHost } from "../navigation/web-host-loader";
import { WebRootSlot } from "../navigation/web-workspace-slot";

export { ErrorScreen as ErrorBoundary } from "../features/shell/error-screen";

openLinksInSystemBrowser();
leaveFirstPageOnBack();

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
 * The Expo-native browser shell's entry (NOH-140): when the opt-in flag is on, in a browser or the
 * Mac app (NOH-300), every document opens in the shell, which loads the web host on demand for
 * locations Expo does not own. The entry location first goes through the central dispatch, so a legacy
 * link becomes canonical and an invalid one recovers with its notice.
 */
function nativeShellEntry(enabled: boolean): ExpoDispatch | null {
  if (!enabled) return null;
  return dispatch(`${window.location.pathname}${window.location.search}${window.location.hash}`);
}

export default function WebRootLayout({
  nativeShell = expoNativeShell,
}: {
  nativeShell?: boolean;
}) {
  // Decided once per document: one history owner (Expo Router) serves it throughout.
  const [overlay] = useState(desktopOverlayWindow);
  const [entry] = useState(() => (overlay ? null : nativeShellEntry(nativeShell)));
  // The Mac app's Quick access and ritual windows are web overlays, never shell documents.
  if (overlay)
    return (
      <Navigator>
        <DesktopOverlay />
      </Navigator>
    );
  return (
    <Navigator>
      {entry ? (
        <DesktopStartup>
          {entry.owner === "expo" ? <RoutePreload /> : null}
          <ExpoBrowserShell entry={entry}>
            <WebRootSlot />
          </ExpoBrowserShell>
        </DesktopStartup>
      ) : (
        <Suspense fallback={null}>
          <CompatWebHost />
        </Suspense>
      )}
    </Navigator>
  );
}
