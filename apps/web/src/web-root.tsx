import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { BrowserRouter } from "react-router-dom";
import { currentApiOrigin } from "./api-origin.js";
import { App } from "./app.js";
import { lazyPage } from "./components/lazy-page.js";
import { MotionProvider } from "./components/motion-provider.js";
import { PortfolioCursor } from "./components/portfolio-cursor/portfolio-cursor.js";
import { queryWindowFocusPolicy } from "./features/desktop/query-policy.js";
import { DesktopStartupGate } from "./features/desktop/updates.js";
import { RitualOverlay } from "./features/tracking/ritual-overlay.js";
import { createAppQueryClient } from "./lib/query-client.js";
import { ControlledRouter, type RendererLocation } from "./renderer.js";
import { isDesktopShell, prepareWebDocument } from "./web-document.js";

export { isDesktopShell, prepareWebDocument };

// The desktop pet window only exists in the Tauri shell; browsers never load it.
const PetOverlay = lazyPage(
  () => import("./features/desktop/pet-overlay.js").then((module) => module.PetOverlay),
  true,
);

export function createWebQueryClient() {
  return createAppQueryClient(
    {
      queries: {
        refetchOnWindowFocus: queryWindowFocusPolicy(isDesktopShell(), window.location.hash),
        retry: false,
        staleTime: 15_000,
      },
    },
    { origin: currentApiOrigin },
  );
}

/**
 * The complete signed-in and public web UI, independent of the bundler that hosts it. A host
 * that owns the browser history passes `router`; a host that keeps one web cache across mounts
 * passes `queryClient`.
 */
export function WebRoot({
  router,
  queryClient: hostClient,
}: {
  router?: RendererLocation | undefined;
  queryClient?: QueryClient | undefined;
} = {}) {
  const [ownClient] = useState(() => hostClient ?? createWebQueryClient());
  const queryClient = hostClient ?? ownClient;
  const desktop = isDesktopShell();
  const content =
    desktop && window.location.hash === "#pet" ? (
      <Suspense fallback={null}>
        <PetOverlay />
      </Suspense>
    ) : desktop && window.location.hash === "#ritual" ? (
      <RitualOverlay />
    ) : (
      <DesktopStartupGate>
        <App />
      </DesktopStartupGate>
    );
  return (
    <MotionProvider>
      <PortfolioCursor />
      <QueryClientProvider client={queryClient}>
        {router ? (
          <ControlledRouter location={router.location} navigate={router.navigate}>
            {content}
          </ControlledRouter>
        ) : (
          <BrowserRouter>{content}</BrowserRouter>
        )}
      </QueryClientProvider>
    </MotionProvider>
  );
}
