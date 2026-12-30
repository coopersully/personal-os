import { Navigator } from "expo-router";
import { useState } from "react";
import { QuestionDialog } from "../components/question-dialog";
import { ExpoBrowserShell } from "../features/shell/browser-shell";
import { isDesktopHost } from "../features/shell/desktop-host";
import { openLinksInSystemBrowser } from "../features/shell/desktop-links";
import {
  DesktopOverlay,
  DesktopStartup,
  desktopOverlayWindow,
} from "../features/shell/desktop-window";
import { RoutePreload } from "../features/shell/route-preload";
import { dispatch } from "../navigation/dispatch";
import { leaveFirstPageOnBack } from "../navigation/web-back";
import { WebRootSlot } from "../navigation/web-workspace-slot";

export { ErrorScreen as ErrorBoundary } from "../features/shell/error-screen";

openLinksInSystemBrowser();
leaveFirstPageOnBack();

/**
 * The browser and Mac app's entry (NOH-140, NOH-300): every document opens in the Expo shell,
 * which loads the web host on demand for locations Expo does not own. The entry location first
 * goes through the central dispatch, so a legacy link becomes canonical and an invalid one
 * recovers with its notice.
 */
const documentEntry = () =>
  dispatch(`${window.location.pathname}${window.location.search}${window.location.hash}`);

export default function WebRootLayout() {
  // Decided once per document: one history owner (Expo Router) serves it throughout.
  const [overlay] = useState(desktopOverlayWindow);
  const [entry] = useState(() => (overlay ? null : documentEntry()));
  return (
    <Navigator>
      {entry ? (
        <DesktopStartup>
          {entry.owner === "expo" ? <RoutePreload /> : null}
          <ExpoBrowserShell entry={entry}>
            <WebRootSlot />
            {isDesktopHost() && <QuestionDialog />}
          </ExpoBrowserShell>
        </DesktopStartup>
      ) : (
        // The Mac app's Quick access and ritual windows are web overlays, never shell documents.
        <DesktopOverlay />
      )}
    </Navigator>
  );
}
