import type { User } from "@personal-os/domain";
import { RendererContext } from "@personal-os/web/renderer";
import {
  type QueryClient,
  QueryClientContext,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { type Href, router, useUnstableGlobalHref } from "expo-router";
import {
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { actionToast } from "../../components/action-toast";
import { AppToaster } from "../../components/app-toaster";
import type { ExpoDispatch } from "../../navigation/dispatch";
import { loadedWebHost, loadWebHost, type WebHostModule } from "../../navigation/web-host-loader";
import { WebWorkspaceActive } from "../../navigation/web-workspace-slot";
import { WorkspaceMotion } from "../../navigation/workspace-motion";
import { nameAccount } from "../auth/account-identity";
import { SessionContext } from "../auth/context";
import type { SessionState } from "../auth/session";
import { ManagerConversation } from "../manager/conversation";
import { resetManagerDraft } from "../manager/conversation-draft";
import { stopNoteSessions } from "../notes/open-sessions";
import { followWorkspaceSettingsChanges } from "../settings/settings-changes.web";
import { MobileDataProvider } from "../tasks/data";
import { AccountSetupScreen } from "./account-setup";
import { type BrowserSession, browserApiOrigin, createBrowserSession } from "./browser-session";
import { ConnectAppScreen } from "./connect-app";
import { desktopHostFetch, followDesktopSession, isDesktopHost } from "./desktop-host";
import { DesktopChanges } from "./desktop-window";
import { useDocumentTheme } from "./document-theme";
import { shellDraws, shellGate, type WrittenLocation } from "./gate";
import { discardInvitationLink, endsInvitation } from "./invitation-link";
import { ManagerPaneProvider } from "./manager-pane";
import { shellNavigate } from "./navigate";
import { RegisterScreen } from "./registration";
import {
  AccountRecovery,
  ResetPasswordScreen,
  SessionChecking,
  ShellSignIn,
  VerifyEmailScreen,
} from "./session-screens";
import { ShellFrame } from "./shell-frame";

const entryNoticeTitle = "Open link";

/** The web host's own cache; opaque here, cleared whenever the account it served ends. */
export type WebCache = { clear(): void };

/** The location Expo Router shows (path, query and fragment), without route path params. */
export function useShellLocation(): WrittenLocation {
  const href = useUnstableGlobalHref();
  return useMemo(() => {
    const url = new URL(href || "/", "https://nohmi.invalid");
    return { pathname: url.pathname, search: url.search, hash: url.hash };
  }, [href]);
}

const written = ({ pathname, search, hash = "" }: WrittenLocation) => `${pathname}${search}${hash}`;
const navigate = (href: string, { replace }: { replace: boolean }) =>
  shellNavigate(href, { replace });

type WebHostProps = Omit<Parameters<WebHostModule["ExpoWebHost"]>[0], "queryClient"> & {
  cache: RefObject<WebCache | null>;
};

function LoadedWebHost({ host, cache, ...props }: WebHostProps & { host: WebHostModule }) {
  const [client] = useState(() => {
    cache.current ??= host.createWebQueryClient();
    return cache.current;
  });
  return <host.ExpoWebHost {...props} queryClient={client} />;
}

/**
 * The web host, loaded on first use only (NOH-140 step 4): the web shell and every web-only page
 * stay out of the Expo route bundles. It follows Expo Router's location and hands every
 * navigation back to it, so one history serves both, and it keeps one web cache per account.
 * While it loads (usually already started for a web entry) the session spinner stays up. This
 * is deliberately not a Suspense fallback: React would hold the reveal back for its 300 ms
 * fallback throttle even after the chunk arrived. A failed load reaches the error boundary.
 */
function WebHost(props: WebHostProps) {
  const [host, setHost] = useState(loadedWebHost);
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (host) return;
    let current = true;
    loadWebHost().then(
      (loaded) => current && setHost(() => loaded),
      (error: unknown) => current && setFailure(() => error),
    );
    return () => {
      current = false;
    };
  }, [host]);
  if (failure) throw failure;
  return host ? <LoadedWebHost host={host} {...props} /> : <SessionChecking />;
}

/** The account's Expo cache when one is mounted above (signed in), else null. */
function useOptionalQueryClient(): QueryClient | null {
  return useContext(QueryClientContext) ?? null;
}

/**
 * A location Expo does not own, rendered by the web host under Expo Router's history. Signed in,
 * the web host's manager pane shows the same Expo conversation (and draft) as the shell's.
 */
export function WebFallback({
  cache,
  signedOut,
}: {
  cache: RefObject<WebCache | null>;
  signedOut: () => void;
}) {
  const location = useShellLocation();
  const mobileClient = useOptionalQueryClient();
  const workspace = useMemo(
    () => ({
      manager: () =>
        mobileClient ? (
          <QueryClientProvider client={mobileClient}>
            <ManagerConversation embedded />
          </QueryClientProvider>
        ) : null,
      onSignedOut: signedOut,
    }),
    [mobileClient, signedOut],
  );
  return (
    <WebHost
      cache={cache}
      workspace={workspace}
      router={{ location: written(location), navigate }}
    />
  );
}

/**
 * Web components and renderer hooks that Expo routes still use read Expo's location through a
 * controlled router; their navigations go through Expo Router like every other.
 */
function ShellRenderer({ children }: PropsWithChildren) {
  const location = useShellLocation();
  return (
    <RendererContext location={`${location.pathname}${location.search}`} navigate={navigate}>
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

/**
 * The signed-in account: its cache, theme, manager pane and either the Expo frame, account setup
 * (full screen, outside the frame) or the web host. Keyed by account id, so the account's caches live exactly as long as it does, and moving
 * between an Expo route and a web page keeps them.
 */
function ShellAccount({
  user,
  mode,
  search,
  blocked,
  retry,
  notice,
  cache,
  signedOut,
  children,
}: PropsWithChildren<{
  user: User;
  mode: "app" | "web" | "setup" | "connect";
  search: string;
  blocked: boolean;
  retry: () => Promise<void>;
  notice: () => string | undefined;
  cache: RefObject<WebCache | null>;
  signedOut: () => void;
}>) {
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
          {mode === "setup" ? (
            <AccountSetupScreen user={user} search={search} />
          ) : mode === "connect" ? (
            <ConnectAppScreen key={search} user={user} search={search} />
          ) : mode === "app" ? (
            <WorkspaceMotion>
              <ShellFrame>
                <ShellRenderer>{children}</ShellRenderer>
              </ShellFrame>
            </WorkspaceMotion>
          ) : (
            <>
              <WebFallback cache={cache} signedOut={signedOut} />
              <WebWorkspaceActive.Provider value={false}>{children}</WebWorkspaceActive.Provider>
            </>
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
  cache,
  children,
}: PropsWithChildren<{
  state: SessionState;
  session: BrowserSession;
  blocked: boolean;
  setBlocked: (blocked: boolean) => void;
  notice: () => string | undefined;
  cache: RefObject<WebCache | null>;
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
  // The web host decided the account ended (its own 401, or its sign-out): learn it here too.
  const signedOut = useCallback(() => void session.restore().catch(() => {}), [session]);
  const signedOutOnWeb = useRef(false);
  useEffect(() => {
    // Leaving a public web page (the landing page) after signing in there: re-read the
    // account so the shell opens it rather than asking the visitor to sign in again.
    if (gate.kind === "web") signedOutOnWeb.current = state.status === "signedOut";
    else if (signedOutOnWeb.current) {
      signedOutOnWeb.current = false;
      void session.restore().catch(() => {});
    }
  }, [gate.kind, state.status, session]);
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
          {gate.screen === "register" ? <RegisterScreen session={session} /> : <ShellSignIn />}
        </>
      );
    case "web":
    case "app":
    case "setup":
    case "connect":
      if (state.status !== "signedIn") return <WebFallback cache={cache} signedOut={signedOut} />;
      return (
        <ShellAccount
          key={state.user.id}
          user={state.user}
          mode={gate.kind}
          search={location.search}
          blocked={blocked}
          notice={notice}
          cache={cache}
          signedOut={signedOut}
          retry={async () => {
            await session.revalidate();
            setBlocked(false);
          }}
        >
          {children}
        </ShellAccount>
      );
    default:
      return <SessionChecking />;
  }
}

/**
 * The Expo-native browser shell (NOH-140): the session gates, document theme, themed toaster and
 * signed-out reset of the web shell, with the rail, app bar, dock and docked manager drawn in
 * React Native Web. Expo Router owns the history; a location Expo does not own renders in the web
 * host, loaded on demand.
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
    // A web-only entry loads the web host while the session check runs; a screen the shell
    // draws itself (sign-in, registration, setup) needs neither it nor an Expo route.
    if (
      entry &&
      entry.owner !== "expo" &&
      !shellDraws(new URL(entry.href, "https://nohmi.invalid").pathname)
    )
      void loadWebHost().catch(() => {});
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
        <ShellGateView
          state={state}
          session={session}
          blocked={blocked}
          setBlocked={setBlocked}
          notice={notice}
          cache={cache}
        >
          {children}
        </ShellGateView>
        <AppToaster />
      </SessionContext.Provider>
    </GestureHandlerRootView>
  );
}
