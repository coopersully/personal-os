import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { createWebQueryClient } from "../../lib/web-query-client.js";
import { DesktopSettingsPanel } from "./settings.js";
import { DesktopStartupGate } from "./updates.js";

/**
 * The Mac app's web-owned controls that the Expo-native shell embeds (NOH-300). Each keeps its
 * own web cache, a router for its links and a web toaster for its feedback; none of them reads
 * the Expo account or history.
 */
function WebIsland({ client, children }: { client: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
      <Toaster theme={typeof window.matchMedia === "function" ? "system" : "light"} />
    </QueryClientProvider>
  );
}

/**
 * Server settings for the signed-out and recovery screens: hosted nohmi or a custom server,
 * as the web sign-in shows them in the Mac app. A server change reaches the shell through the
 * host's `desktop-settings-changed` event.
 */
export function DesktopServerSettings() {
  const [client] = useState(createWebQueryClient);
  return (
    <WebIsland client={client}>
      <DesktopSettingsPanel connectionOnly />
    </WebIsland>
  );
}

function Opened({ onOpen }: { onOpen: () => void }) {
  useEffect(() => onOpen(), [onOpen]);
  return null;
}

/**
 * Holds the Expo shell behind the startup update gate, as `WebRoot` holds the Vite renderer:
 * while an update blocks startup the window shows its progress. Once the gate opens it stays
 * open for this document, and `children` render outside the web cache.
 */
export function DesktopStartupHold({ children }: { children: ReactNode }) {
  const [client] = useState(createWebQueryClient);
  const [open, setOpen] = useState(false);
  if (open) return children;
  return (
    <WebIsland client={client}>
      <DesktopStartupGate>
        <Opened onOpen={() => setOpen(true)} />
      </DesktopStartupGate>
    </WebIsland>
  );
}
