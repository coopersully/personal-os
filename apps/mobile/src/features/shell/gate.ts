import {
  navigationReturnTarget,
  normalizedPath,
  signInHref,
  workspaceAccess,
} from "@personal-os/client-features/navigation";
import type { User } from "@personal-os/domain";
import { owns } from "../../navigation/dispatch";
import type { SessionState } from "../auth/session";

/** The signed-out screens the Expo shell draws itself: sign-in, recovery and registration. */
const shellSignInPaths: ReadonlySet<string> = new Set(["/login", "/forgot-password", "/signup"]);

/** First-time account setup, which the shell draws full screen outside the workspace frame. */
const setupPath = "/setup";

/** Where an app that asks to sign in waits for the person's approval, also drawn full screen. */
const connectPath = "/connect";

/**
 * Whether the shell draws `pathname` itself rather than through Expo Router or the web host, so
 * an entry there needs neither preloaded.
 */
export function shellDraws(pathname: string): boolean {
  const path = normalizedPath(pathname);
  return shellSignInPaths.has(path) || path === setupPath || path === connectPath;
}

export type WrittenLocation = { pathname: string; search: string; hash?: string };

/** An email verification or password reset link; both carry a secret and open on any path. */
export function authToken(
  search: string,
): { screen: "verify-email" | "reset-password"; token: string } | undefined {
  const params = new URLSearchParams(search);
  const verify = params.get("verifyEmail");
  if (verify) return { screen: "verify-email", token: verify };
  const reset = params.get("resetPassword");
  if (reset) return { screen: "reset-password", token: reset };
  return undefined;
}

/**
 * Web pages that need no account check from the shell: desktop downloads and the error preview.
 * The web host renders them, signed in or not. The landing is a static page outside the app.
 */
const publicWebPaths: ReadonlySet<string> = new Set(["/downloads", "/dev/errors"]);

export type ShellGate =
  | { kind: "checking" }
  | { kind: "unavailable" }
  | { kind: "token"; screen: "verify-email" | "reset-password"; token: string }
  /** A signed-out screen: sign-in (with recovery) or registration. */
  | { kind: "sign-in"; screen: "sign-in" | "register" }
  /** First-time setup, or its replay from Settings, drawn full screen by the shell. */
  | { kind: "setup"; user: User }
  /** An app's sign-in request, approved or refused full screen. */
  | { kind: "connect"; user: User }
  /** Replace the location inside the shell. */
  | { kind: "redirect"; href: string }
  /** The web host renders this location, loaded on demand under the same history. */
  | { kind: "web" }
  | { kind: "app"; user: User };

const written = ({ pathname, search, hash = "" }: WrittenLocation) => `${pathname}${search}${hash}`;

/**
 * The session gates of the web shell (`SessionApp`/`AppContent`/`AuthenticatedExperience` in
 * apps/web/src/app.tsx), decided for the Expo shell. A verification or reset link wins over the
 * session; public web pages open without a check; a signed-out visit goes to sign-in with its
 * return target; a signed-in visit to a sign-in or registration screen returns to that target; an
 * unfinished account goes to setup, which the shell draws; a location outside the account's
 * workspaces goes to its home; and a location Expo does not own opens
 * in the web host.
 */
export function shellGate(state: SessionState, location: WrittenLocation): ShellGate {
  const path = normalizedPath(location.pathname);
  const token = authToken(location.search);
  if (token) return { kind: "token", ...token };
  if (path === "/" && state.status === "signedIn")
    return { kind: "redirect", href: workspaceAccess(state.user).home };
  if (publicWebPaths.has(path)) return { kind: "web" };
  if (state.status === "checking") return { kind: "checking" };
  if (state.status === "unavailable") return { kind: "unavailable" };
  if (state.status === "signedOut") {
    if (shellSignInPaths.has(path))
      return { kind: "sign-in", screen: path === "/signup" ? "register" : "sign-in" };
    return { kind: "redirect", href: signInHref(written(location)) };
  }
  if (state.status !== "signedIn") return { kind: "checking" };
  const user = state.user;
  const access = workspaceAccess(user);
  if (shellSignInPaths.has(path)) {
    const next =
      navigationReturnTarget(new URLSearchParams(location.search).get("next")) ?? access.home;
    return { kind: "redirect", href: next };
  }
  // The app is waiting on this answer, so it comes before setup and any workspace.
  if (path === connectPath) return { kind: "connect", user };
  const unfinished = user.setup.status === "not_started" || user.setup.status === "in_progress";
  if (unfinished && path !== setupPath) return { kind: "redirect", href: setupPath };
  if (path === setupPath) return { kind: "setup", user };
  if (!access.opens(written(location))) return { kind: "redirect", href: access.home };
  if (!owns(path, location.search)) return { kind: "web" };
  return { kind: "app", user };
}
