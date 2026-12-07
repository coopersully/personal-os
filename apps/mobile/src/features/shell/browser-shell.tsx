import type { User } from "@personal-os/domain";
import { RendererContext } from "@personal-os/web/expo-host";
import { type Href, router, useGlobalSearchParams, usePathname } from "expo-router";
import { type PropsWithChildren, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { actionToast } from "../../components/action-toast";
import { AppToaster } from "../../components/app-toaster";
import { type ExpoDispatch, expoHref } from "../../navigation/dispatch";
import { WorkspaceMotion } from "../../navigation/workspace-motion";
import { SessionContext } from "../auth/context";
import type { SessionState } from "../auth/session";
import { resetManagerDraft } from "../manager/conversation-draft";
import { MobileDataProvider } from "../tasks/data";
import { type BrowserSession, browserApiOrigin, createBrowserSession } from "./browser-session";
import { useDocumentTheme } from "./document-theme";
import { shellGate, shellOwns, type WrittenLocation } from "./gate";
import { handOff } from "./handoff";
import {
  AccountRecovery,
  ResetPasswordScreen,
  SessionChecking,
  ShellSignIn,
  VerifyEmailScreen,
} from "./session-screens";
import { ShellFrame } from "./shell-frame";

const entryNoticeTitle = "Open link";

/** The location Expo Router shows, with its query, re-read whenever either changes. */
function useShellLocation(): WrittenLocation {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const search = useMemo(() => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (item !== undefined) query.append(key, item);
      }
    }
    const text = query.toString();
    return text ? `?${text}` : "";
  }, [params]);
  return { pathname, search, hash: window.location.hash };
}

/**
 * Web components and renderer hooks that Expo routes still use read Expo's location through a
 * controlled router; their navigations go through Expo Router, or hand off to the web host.
 */
function ShellRenderer({ children }: PropsWithChildren) {
  const { pathname, search } = useShellLocation();
  const navigate = useCallback((href: string, { replace }: { replace: boolean }) => {
    if (!shellOwns(new URL(href, "https://nohmi.invalid"))) {
      handOff(href, { push: !replace });
      return;
    }
    const target = expoHref(href) as Href;
    if (replace) router.replace(target);
    else router.push(target);
  }, []);
  return (
    <RendererContext location={`${pathname}${search}`} navigate={navigate}>
      {children}
    </RendererContext>
  );
}

/** The signed-in account: its cache, theme, motion and frame. Keyed by account id. */
function ShellAccount({
  user,
  blocked,
  retry,
  notice,
  children,
}: PropsWithChildren<{
  user: User;
  blocked: boolean;
  retry: () => Promise<void>;
  notice: () => string | undefined;
}>) {
  useDocumentTheme(user.theme);
  useEffect(() => {
    // An entry link that could not open recovers first; say so once the account is shown.
    const pending = notice();
    if (pending) actionToast(entryNoticeTitle).error(pending);
  }, [notice]);
  return (
    <MobileDataProvider>
      <WorkspaceMotion>
        <ShellFrame>
          <ShellRenderer>{children}</ShellRenderer>
        </ShellFrame>
      </WorkspaceMotion>
      {blocked ? <AccountRecovery retry={retry} /> : null}
    </MobileDataProvider>
  );
}

function SignedOutTheme() {
  useDocumentTheme("system");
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
  const target = gate.kind === "redirect" || gate.kind === "handoff" ? gate.href : undefined;
  useEffect(() => {
    if (!target) return;
    if (gate.kind === "handoff") handOff(target);
    else router.replace(target as Href);
  }, [gate.kind, target]);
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
          <ShellSignIn />
        </>
      );
    case "app":
      return (
        <ShellAccount
          key={gate.user.id}
          user={gate.user}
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
      return <SessionChecking />;
  }
}

/**
 * The Expo-native browser shell (NOH-140 steps 1–2): the session gates, document theme,
 * themed toaster and signed-out reset of the web shell, with the rail, app bar and dock drawn
 * in React Native Web. It renders Expo routes only; anything else is handed to the web host.
 */
export function ExpoBrowserShell({
  entry,
  children,
}: PropsWithChildren<{ entry?: ExpoDispatch | undefined }>) {
  const [state, setState] = useState<SessionState>({ status: "checking", user: null });
  const [blocked, setBlocked] = useState(false);
  const [session] = useState(() =>
    createBrowserSession({
      origin: browserApiOrigin(),
      onChange: (next) => {
        // Leaving an account resets what it left behind: its manager draft and recovery state.
        if (next.status === "signedOut") {
          resetManagerDraft();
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
  }, [entry]);
  useEffect(() => {
    // A failed check leaves the state `unavailable`, which shows account recovery.
    void session.restore().catch(() => {});
  }, [session]);
  useEffect(() => {
    // Returning to the tab re-reads the account; an outage blocks it until recovery succeeds.
    const check = () => {
      if (document.visibilityState !== "visible") return;
      void session.revalidate().catch(() => setBlocked(true));
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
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
        >
          {children}
        </ShellGateView>
        <AppToaster />
      </SessionContext.Provider>
    </GestureHandlerRootView>
  );
}
