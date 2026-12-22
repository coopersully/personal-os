import { clientSessionScope } from "@personal-os/client-features/session";
import type { User } from "@personal-os/domain";
import { useRendererLocation } from "@personal-os/web/renderer";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type Href, router, usePathname } from "expo-router";
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { actionToast } from "../components/action-toast";
import { AppToaster } from "../components/app-toaster";
import { nameAccount } from "../features/auth/account-identity";
import { SessionContext } from "../features/auth/context";
import { bindQueryClientSession } from "../features/auth/query-session";
import { createRendererSession } from "../features/auth/renderer-session";
import { ManagerConversation } from "../features/manager/conversation";
import { resetManagerDraft } from "../features/manager/conversation-draft";
import { ManagerPaneVisibility } from "../features/manager/pane-visibility";
import { followWorkspaceSettingsChanges } from "../features/settings/settings-changes.web";
import { createMobileQueryClient } from "../features/tasks/data";
import { dispatch, expoAlias, expoHref, owns } from "./dispatch";
import type { WebHostModule } from "./web-host-loader";
import { WebShellOwnsCapture } from "./web-shell-capture";
import { WebWorkspaceActive, WebWorkspaceSlot } from "./web-workspace-slot";

const FeatureCache = createContext<QueryClient | null>(null);

const entryNoticeTitle = "Open link";

function BrowserAccount({
  user,
  takeNotice,
  createTransport,
  children,
}: PropsWithChildren<{
  user: User;
  takeNotice: () => string | undefined;
  createTransport: WebHostModule["expoRendererTransport"];
}>) {
  const [open, setOpen] = useState(false);
  const pane = useMemo(() => ({ open, setOpen }), [open]);
  const [client] = useState(() => nameAccount(createMobileQueryClient(), user));
  const [transport] = useState(createTransport);
  // The shared client session (NOH-75) decides which account and server this cache may hold:
  // a confirmed identity activates the scope, an authoritative 401 or leaving the account ends it.
  const scope = bindQueryClientSession(client);
  const [browser] = useState(() =>
    createRendererSession(transport, user, () => {
      scope.reject();
      window.location.reload();
    }),
  );
  useEffect(() => {
    browser.open();
    return () => {
      browser.close();
      client.clear();
    };
  }, [browser, client]);
  // The account is keyed by id, so this scope lives exactly as long as the account does.
  const accountId = user.id;
  useEffect(() => {
    const confirmed = clientSessionScope({ accountId, origin: transport.origin });
    if (confirmed) scope.confirm(confirmed);
    return () => void scope.signOut();
  }, [scope, accountId, transport.origin]);
  useEffect(() => followWorkspaceSettingsChanges(client), [client]);
  useEffect(() => {
    // An entry link that could not open recovers before sign-in; say so once the account's
    // toaster is mounted.
    const notice = takeNotice();
    if (notice) actionToast(entryNoticeTitle).error(notice);
  }, [takeNotice]);
  return (
    <SessionContext.Provider
      value={{ state: { status: "signedIn", user }, session: browser.session }}
    >
      <ManagerPaneVisibility.Provider value={pane}>
        <FeatureCache.Provider value={client}>{children}</FeatureCache.Provider>
      </ManagerPaneVisibility.Provider>
      <AppToaster />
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

/**
 * Follows an alias the browser reached without leaving Expo's current screen (NOH-163), such as
 * `/tasks?review=open` written over `/tasks`: `enter` only runs when the path changes, so the
 * written location is read here and replaced with its Expo screen.
 */
function AliasFollower() {
  const location = useRendererLocation();
  const expoPath = usePathname();
  const written = `${location.pathname}${location.search}`;
  const aliased = expoAlias(location.pathname.replace(/\/+$/, "") || "/", location.search);
  useEffect(() => {
    if (!aliased) return;
    // One snapshot of the window gives both the entry and its fragment. When the window has
    // already moved past the aliased entry, that newer entry is left alone.
    const { pathname, search, hash } = window.location;
    if (`${pathname}${search}` !== written) return;
    const target = expoHref(`${pathname}${search}${hash}`);
    if (expoPath !== new URL(target, "https://nohmi.invalid").pathname)
      router.replace(target as Href);
  }, [aliased, written, expoPath]);
  return null;
}

/**
 * Normalizes the document's entry location once through the central dispatch (NOH-145/156):
 * a legacy link becomes canonical and an invalid one goes to its recovery, keeping the Expo
 * screen addresses this host serves. The recovery notice waits for the signed-in toaster.
 */
function useEntryDispatch() {
  const [entry] = useState(() =>
    dispatch(`${window.location.pathname}${window.location.search}${window.location.hash}`),
  );
  const notice = useRef(entry.notice);
  useEffect(() => {
    if (entry.replace) router.replace(entry.href as Href);
  }, [entry]);
  return useCallback(() => {
    const pending = notice.current;
    notice.current = undefined;
    return pending;
  }, []);
}

/**
 * The compatibility web host (the shell's kill switch, and the Mac app): the web shell from
 * apps/web/src/app.tsx owns the browser history and renders Expo-owned routes inside its chrome.
 * The root layout loads this module, with the web host it is given, only when the Expo-native
 * shell is off; it never imports the web host itself, so the web host stays one lazy chunk.
 */
export default function CompatWebHost({ host }: { host: WebHostModule }) {
  const pathname = usePathname();
  const takeNotice = useEntryDispatch();
  return (
    <host.ExpoWebHost
      workspace={{
        owns,
        pathname,
        onSignedOut: resetManagerDraft,
        // An address with an Expo alias (NOH-163) opens its screen; the browser follows.
        enter: (href) => router.replace(expoHref(href) as Href),
        wrap: (user, content) => (
          <BrowserAccount
            key={user.id}
            user={user}
            takeNotice={takeNotice}
            createTransport={host.expoRendererTransport}
          >
            {content}
          </BrowserAccount>
        ),
        render: (active) => (
          <UniversalView>
            <AliasFollower />
            <WebShellOwnsCapture.Provider value={true}>
              <WebWorkspaceActive.Provider value={active}>
                <WebWorkspaceSlot groups={["(workspaces)", "settings"]} />
              </WebWorkspaceActive.Provider>
            </WebShellOwnsCapture.Provider>
          </UniversalView>
        ),
        manager: () => (
          <UniversalView>
            <ManagerConversation embedded />
          </UniversalView>
        ),
      }}
    />
  );
}
