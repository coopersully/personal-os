import type { User } from "@personal-os/domain";
import { ExpoWebHost, expoRendererTransport } from "@personal-os/web/expo-host";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type Href, Navigator, router, usePathname } from "expo-router";
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { AppToaster } from "../components/app-toaster";
import { SessionContext } from "../features/auth/context";
import { createRendererSession } from "../features/auth/renderer-session";
import { isExpoCalendarRoute } from "../features/calendar/web-route";
import { isExpoFinanceRoute } from "../features/finances/web-route";
import { isExpoMailRoute } from "../features/mail/web-route";
import { ManagerConversation } from "../features/manager/conversation";
import { resetManagerDraft } from "../features/manager/conversation-draft";
import { ManagerPaneVisibility } from "../features/manager/pane-visibility";
import { createMobileQueryClient } from "../features/tasks/data";
import { isExpoTaskRoute } from "../features/tasks/web-route";
import { WebWorkspaceActive, WebWorkspaceSlot } from "../navigation/web-workspace-slot";

const expoPaths = new Set([
  "/today",
  "/reviews",
  "/calendar-event",
  "/calendar-event-blocks",
  "/calendar-event-edit",
  "/finance-account",
  "/finance-account-duplicate",
  "/finance-account-edit",
  "/finance-automation-new",
  "/finance-automations",
  "/finance-budget-category",
  "/finance-budget-edit",
  "/finance-budget-plan",
  "/finance-cashflow",
  "/finance-chat-reference",
  "/finance-goal",
  "/finance-goal-edit",
  "/finance-goal-progress",
  "/finance-import",
  "/finance-notification",
  "/finance-reviews",
  "/finance-setup",
  "/finance-transaction",
  "/finance-transaction-edit",
  "/task-browser",
  "/task-container",
  "/task-containers",
  "/task-editor",
  "/task-preferences",

  "/messages",
  "/agent-chat",
  "/finances/decisions",
  "/mail/decisions",
  "/tasks/decisions",
  "/calendar/decisions",
]);
const FeatureCache = createContext<QueryClient | null>(null);

function BrowserAccount({ user, children }: PropsWithChildren<{ user: User }>) {
  const [open, setOpen] = useState(false);
  const pane = useMemo(() => ({ open, setOpen }), [open]);
  const [client] = useState(createMobileQueryClient);
  const [browser] = useState(() =>
    createRendererSession(expoRendererTransport(), user, () => window.location.reload()),
  );
  useEffect(() => {
    browser.open();
    return () => {
      browser.close();
      client.clear();
    };
  }, [browser, client]);
  return (
    <SessionContext.Provider
      value={{ state: { status: "signedIn", user }, session: browser.session }}
    >
      <ManagerPaneVisibility.Provider value={pane}>
        <FeatureCache.Provider value={client}>{children}</FeatureCache.Provider>
      </ManagerPaneVisibility.Provider>
      <GestureHandlerRootView pointerEvents="box-none" style={{ position: "absolute", inset: 0 }}>
        <AppToaster />
      </GestureHandlerRootView>
    </SessionContext.Provider>
  );
}

function UniversalView({ children }: PropsWithChildren) {
  const client = useContext(FeatureCache);
  if (!client) throw new Error("The Expo workspace requires an authenticated account.");
  return (
    <GestureHandlerRootView style={{ flex: 1, minHeight: 0 }}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </GestureHandlerRootView>
  );
}

export default function WebRootLayout() {
  const pathname = usePathname();
  return (
    <Navigator>
      <ExpoWebHost
        workspace={{
          owns: (path, search) =>
            expoPaths.has(path) ||
            isExpoTaskRoute(path, search) ||
            isExpoMailRoute(path, search) ||
            isExpoCalendarRoute(path, search) ||
            isExpoFinanceRoute(path, search),
          pathname,
          onSignedOut: resetManagerDraft,
          enter: (href) => router.replace(href as Href),
          wrap: (user, content) => (
            <BrowserAccount key={user.id} user={user}>
              {content}
            </BrowserAccount>
          ),
          render: (active) => (
            <UniversalView>
              <WebWorkspaceActive.Provider value={active}>
                <WebWorkspaceSlot groups={["(workspaces)", "settings"]} />
              </WebWorkspaceActive.Provider>
            </UniversalView>
          ),
          manager: () => (
            <UniversalView>
              <ManagerConversation embedded />
            </UniversalView>
          ),
        }}
      />
    </Navigator>
  );
}
