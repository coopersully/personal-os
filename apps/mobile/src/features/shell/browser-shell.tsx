import type { User } from "@personal-os/domain";
import { RendererContext } from "@personal-os/web/renderer";
import { useQueryClient } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { type PropsWithChildren, useEffect, useMemo, useRef, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { actionToast } from "../../components/action-toast";
import { AppToaster } from "../../components/app-toaster";
import type { ExpoDispatch } from "../../navigation/dispatch";
import { loadWebHost } from "../../navigation/web-host-loader";
import { WebWorkspaceActive } from "../../navigation/web-workspace-slot";
import { WorkspaceMotion } from "../../navigation/workspace-motion";
import { nameAccount } from "../auth/account-identity";
import { SessionContext } from "../auth/context";
import type { SessionState } from "../auth/session";
import { resetManagerDraft } from "../manager/conversation-draft";
import { stopNoteSessions } from "../notes/open-sessions";
import { SetupCover } from "../onboarding/cover";
import { useJustMade } from "../onboarding/draft";
import { SignUp } from "../onboarding/sign-up";
import { followWorkspaceSettingsChanges } from "../settings/settings-changes.web";
import { useConnectionReturn } from "../settings/use-connection-return";
import { MobileDataProvider } from "../tasks/data";
import { AccountSetupScreen } from "./account-setup";
import { type BrowserSession, browserApiOrigin, createBrowserSession } from "./browser-session";
import { ConnectAppScreen } from "./connect-app";
import { desktopHostFetch, followDesktopSession, isDesktopHost } from "./desktop-host";
import { DesktopChanges } from "./desktop-window";
import { useDocumentTheme } from "./document-theme";
import { ConnectionSignedOutScreen, FinishConnectionScreen } from "./finish-connection";
import { type ShellGate, shellGate } from "./gate";
import { discardInvitationLink, endsInvitation } from "./invitation-link";
import { ManagerPaneProvider } from "./manager-pane";
import { shellNavigate } from "./navigate";
import {
  AccountRecovery,
  ResetPasswordScreen,
  SessionChecking,
  ShellSignIn,
  VerifyEmailScreen,
} from "./session-screens";
import { ShellFrame } from "./shell-frame";
import { useShellLocation, type WebCache, WebCacheContext, WebPage, webNavigate } from "./web-page";

const entryNoticeTitle = "Open link";

/**
 * Web components and renderer hooks that Expo routes still use read Expo's location through a
 * controlled router; their navigations go through Expo Router like every other.
 */
function ShellRenderer({ children }: PropsWithChildren) {
  const location = useShellLocation();
  return (
    <RendererContext location={`${location.pathname}${location.search}`} navigate={webNavigate}>
      {children}
    </RendererContext>
  );
}

/** Runs before its children render, so their first read already knows the account. */
function AccountIdentity({ user, children }: PropsWithChildren<{ user: User }>) {
  const client = useQueryClient();
  useState(() => nameAccount(client, user));
  // Settings pages in the web host save through its own cache; re-read Expo's copy.
  useEffect(() => followWorkspaceSettingsChanges(client), [client]);
  return children;
}

/** Confirms a connector's return to Settings; setup confirms its own (`AccountSetupScreen`). */
function SettingsConnectionReturn() {
  const client = useQueryClient();
  useConnectionReturn(
    useShellLocation(),
    () => void client.invalidateQueries({ queryKey: ["settings"] }),
  );
  return null;
}

/**
 * The signed-in account: its cache, theme, manager pane and either the workspace frame or a full
 * screen of the shell's own (account setup, an app's sign-in request). Keyed by account id, so
 * the account's caches live exactly as long as it does.
 */
function ShellAccount({
  gate,
  search,
  blocked,
  retry,
  notice,
  children,
}: PropsWithChildren<{
  gate: Extract<ShellGate, { user: User }>;
  search: string;
  blocked: boolean;
  retry: () => Promise<void>;
  notice: () => string | undefined;
}>) {
  const { user } = gate;
  // An Expo route keeps its navigators under a web page, so going back restores it as it was.
  const web = gate.kind === "app" && gate.web;
  useDocumentTheme();
  useEffect(() => {
    // An entry link that could not open recovers first; say so once the account is shown.
    const pending = notice();
    if (pending) actionToast(entryNoticeTitle).error(pending);
  }, [notice]);
  return (
    <MobileDataProvider>
      <AccountIdentity user={user}>
        <ManagerPaneProvider>
          {gate.kind === "setup" ? (
            <AccountSetupScreen user={user} search={search} />
          ) : gate.kind === "connect" ? (
            <ConnectAppScreen key={search} user={user} search={search} />
          ) : gate.kind === "connection" ? (
            <FinishConnectionScreen key={search} search={search} />
          ) : (
            <WorkspaceMotion>
              <SettingsConnectionReturn />
              <ShellFrame detailed={web}>
                {web ? <WebPage user={user} /> : null}
                <WebWorkspaceActive.Provider value={!web}>
                  <ShellRenderer>{children}</ShellRenderer>
                </WebWorkspaceActive.Provider>
              </ShellFrame>
            </WorkspaceMotion>
          )}
        </ManagerPaneProvider>
        {blocked ? <AccountRecovery retry={retry} /> : null}
        <DesktopChanges />
      </AccountIdentity>
    </MobileDataProvider>
  );
}

function SignedOutTheme() {
  useDocumentTheme();
  return null;
}

function ShellGateView({
  state,
  session,
  blocked,
  setBlocked,
  notice,
  children,
}: PropsWithChildren<{
  state: SessionState;
  session: BrowserSession;
  blocked: boolean;
  setBlocked: (blocked: boolean) => void;
  notice: () => string | undefined;
}>) {
  const location = useShellLocation();
  const gate = shellGate(state, location);
  const target = gate.kind === "redirect" ? gate.href : undefined;
  useEffect(() => {
    if (target) router.replace(target as Href);
  }, [target]);
  const invitationOver = endsInvitation(state.status, gate);
  useEffect(() => {
    if (invitationOver) discardInvitationLink();
  }, [invitationOver]);
  const justMade = useJustMade();
  switch (gate.kind) {
    case "token":
      return (
        <>
          <SignedOutTheme />
          {gate.screen === "verify-email" ? (
            <VerifyEmailScreen token={gate.token} session={session} />
          ) : (
            <ResetPasswordScreen token={gate.token} session={session} />
          )}
        </>
      );
    case "unavailable":
      return <AccountRecovery retry={session.restore} />;
    case "sign-in":
      return (
        <>
          <SignedOutTheme />
          {gate.screen === "register" ? (
            <SignUp
              welcome={false}
              session={session}
              // Where the person was going survives the change of page.
              onSignIn={() => shellNavigate(`/login${location.search}`)}
            />
          ) : (
            <ShellSignIn />
          )}
        </>
      );
    case "connection-signed-out":
      return (
        <>
          <SignedOutTheme />
          <ConnectionSignedOutScreen search={location.search} />
        </>
      );
    case "downloads":
      return (
        <>
          <SignedOutTheme />
          <WebPage />
        </>
      );
    case "app":
    case "setup":
    case "connect":
    case "connection":
      return (
        <ShellAccount
          key={gate.user.id}
          gate={gate}
          search={location.search}
          blocked={blocked}
          notice={notice}
          retry={async () => {
            await session.revalidate();
            setBlocked(false);
          }}
        >
          {children}
        </ShellAccount>
      );
    default:
      return justMade ? <SetupCover /> : <SessionChecking />;
  }
}

/**
 * The Expo-native browser shell (NOH-140): the session gates, document theme, themed toaster and
 * signed-out reset of the web shell, with the rail, app bar, dock and docked manager drawn in
 * React Native Web. Expo Router owns the history; the few pages Expo has no screen for are drawn
 * by the web host inside the frame, loaded on demand.
 */
export function ExpoBrowserShell({
  entry,
  children,
}: PropsWithChildren<{ entry?: ExpoDispatch | undefined }>) {
  const [state, setState] = useState<SessionState>({ status: "checking", user: null });
  const [blocked, setBlocked] = useState(false);
  const cache = useRef<WebCache | null>(null);
  const account = useRef<string | null>(null);
  const [session] = useState(() =>
    createBrowserSession({
      origin: browserApiOrigin(),
      ...(isDesktopHost() ? { fetch: desktopHostFetch, kind: "desktop-bridge" as const } : {}),
      onChange: (next) => {
        // Leaving an account resets what it left behind: its manager draft, recovery state and
        // the web host's cache, so another account never sees the previous one's web reads.
        const owner = next.status === "signedIn" ? next.user.id : null;
        if (next.status === "signedOut" || (owner !== null && owner !== account.current)) {
          if (next.status === "signedOut") resetManagerDraft();
          stopNoteSessions();
          if (account.current !== null || next.status === "signedOut") {
            cache.current?.clear();
            cache.current = null;
          }
        }
        if (next.status === "signedIn" || next.status === "signedOut") {
          account.current = owner;
          // Any answer about the account ends the block an unanswered check left behind.
          setBlocked(false);
        }
        setState(next);
      },
    }),
  );
  const pendingNotice = useRef(entry?.notice);
  const [notice] = useState(() => () => {
    const pending = pendingNotice.current;
    pendingNotice.current = undefined;
    return pending;
  });
  useEffect(() => {
    if (entry?.replace) router.replace(entry.href as Href);
    // A web page entry loads the web host while the session check runs.
    if (entry?.owner === "web") void loadWebHost().catch(() => {});
  }, [entry]);
  useEffect(() => {
    // A failed check leaves the state `unavailable`, which shows account recovery.
    void session.restore().catch(() => {});
  }, [session]);
  useEffect(
    () =>
      // In the Mac app the native host owns the session: a server change or a rejected session
      // re-reads the account from the host's current server.
      followDesktopSession({
        reread: () => void session.restore().catch(() => {}),
        failed: () =>
          actionToast("Connect to nohmi").error(
            "The Mac app couldn’t follow account changes. Reopen nohmi to retry.",
          ),
      }),
    [session],
  );
  useEffect(() => {
    // Returning to the tab re-reads the account; an outage blocks it until recovery succeeds.
    const check = () => {
      if (document.visibilityState !== "visible") return;
      void session.revalidate().catch(() => setBlocked(true));
    };
    window.addEventListener("focus", check);
    // A computer waking up checks before its network is back.
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [session]);
  const value = useMemo(() => ({ state, session }), [state, session]);
  return (
    <GestureHandlerRootView style={{ flex: 1, minHeight: 0 }}>
      <SessionContext.Provider value={value}>
        <WebCacheContext.Provider value={cache}>
          <ShellGateView
            state={state}
            session={session}
            blocked={blocked}
            setBlocked={setBlocked}
            notice={notice}
          >
            {children}
          </ShellGateView>
        </WebCacheContext.Provider>
        <AppToaster />
      </SessionContext.Provider>
    </GestureHandlerRootView>
  );
}
