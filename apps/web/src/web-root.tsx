import type { User } from "@personal-os/domain";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { BrowserRouter, useInRouterContext } from "react-router-dom";
import { lazyPage } from "./components/lazy-page.js";
import { MotionProvider } from "./components/motion-provider.js";
import { RitualOverlay } from "./features/tracking/ritual-overlay.js";
import { createWebQueryClient } from "./lib/web-query-client.js";
import { ControlledRouter, type RendererLocation } from "./renderer.js";
import { isDesktopShell } from "./web-document.js";
import { WebPages } from "./web-pages.js";

// The desktop pet window only exists in the Tauri shell; browsers never load it.
const PetOverlay = lazyPage(
  () => import("./features/desktop/pet-overlay.js").then((module) => module.PetOverlay),
  true,
);

/**
 * The DOM pages and Mac app overlay windows the Expo shell hosts. The shell passes `router`
 * because it owns the browser history, `queryClient` to keep one web cache across mounts, and the
 * signed-in `user`; an overlay window passes none of them.
 */
export function WebRoot({
  router,
  queryClient: hostClient,
  user,
}: {
  router?: RendererLocation | undefined;
  queryClient?: QueryClient | undefined;
  user?: User | undefined;
} = {}) {
  // An Expo route, such as Settings, already sits in the shell's router and follows it.
  const routed = useInRouterContext();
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
      <WebPages user={user} />
    );
  return (
    <MotionProvider>
      <QueryClientProvider client={queryClient}>
        {routed ? (
          content
        ) : router ? (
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
