import { workspaceAccess } from "@personal-os/client-features/navigation";
import type { User } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { Suspense, useEffect, useMemo, useRef } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { api } from "./api.js";
import { AppRecovery } from "./components/app-recovery.js";
import { lazyPage } from "./components/lazy-page.js";
import { LoadingIndicator } from "./components/material-state.js";
import { Toaster } from "./components/ui/sonner.js";
import { TooltipProvider } from "./components/ui/tooltip.js";
import { useFadingScrollbars } from "./hooks/use-fading-scrollbars.js";
import { WorkspaceAccessProvider } from "./navigation/access.js";

const DesktopDownloads = lazyPage(() =>
  import("./features/desktop/downloads.js").then((module) => module.DesktopDownloads),
);
const DesktopSettingsPages = lazyPage(() =>
  import("./features/desktop/settings-pages.js").then((module) => module.DesktopSettingsPages),
);
const FinanceWorkspacePage = lazyPage(() =>
  import("./features/finances/workspace-page.js").then((module) => module.FinanceWorkspacePage),
);

/**
 * The DOM pages the Expo shell has no screen for: downloads, the Mac app's own Settings and the
 * detailed Finance tools. The shell owns the session, the frame around these pages and which
 * addresses reach them (`webOwns` and the Settings targets in apps/mobile).
 */
export function WebPages({ user }: { user?: User | undefined }) {
  useFadingScrollbars();
  const { pathname } = useLocation();
  return (
    <>
      <Toaster position="bottom-right" theme="system" />
      {pathname === "/downloads" ? (
        <Suspense fallback={<LoadingIndicator label="Opening downloads" />}>
          <DesktopDownloads standalone />
        </Suspense>
      ) : user ? (
        <AccountPages user={user} />
      ) : null}
    </>
  );
}

function AccountPages({ user }: { user: User }) {
  // Seeds the web cache with the account the shell already read; pages look it up as `me`.
  const { data: me } = useQuery({ initialData: user, queryFn: api.getMe, queryKey: ["me"] });
  const access = useMemo(() => workspaceAccess(me), [me]);
  const { pathname } = useLocation();
  const scroller = useRef<HTMLDivElement>(null);
  // Every page opens at its top; they share one scroller.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the path is what opens a page.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [pathname]);
  return (
    <AppRecovery owner={me.id} access={access} accountBlocked={false}>
      <TooltipProvider>
        <WorkspaceAccessProvider value={access}>
          <div className="web-page">
            <div className="web-page__scroll" ref={scroller}>
              <Suspense fallback={<LoadingIndicator label="Opening page" />}>
                <Routes>
                  <Route path="/finances/*" element={<FinanceWorkspacePage ownerId={me.id} />} />
                  <Route path="/settings" element={<DesktopSettingsPages user={me} />} />
                  <Route path="*" element={<Navigate replace to={access.home} />} />
                </Routes>
              </Suspense>
            </div>
          </div>
        </WorkspaceAccessProvider>
      </TooltipProvider>
    </AppRecovery>
  );
}
