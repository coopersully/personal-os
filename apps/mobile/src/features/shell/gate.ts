import {
  navigationReturnTarget,
  normalizedPath,
  signInHref,
  workspaceAccess,
} from "@personal-os/client-features/navigation";
import { finishConnectionPath, type User } from "@personal-os/domain";
import { owns, recoveredHref, webOwns } from "../../navigation/dispatch";
import type { SessionState } from "../auth/session";

/** The signed-out screens the Expo shell draws itself: sign-in, recovery and registration. */
const shellSignInPaths: ReadonlySet<string> = new Set(["/login", "/forgot-password", "/signup"]);

/** First-time account setup, which the shell draws full screen outside the workspace frame. */
const setupPath = "/setup";

/** Where an app that asks to sign in waits for the person's approval, also drawn full screen. */
const connectPath = "/connect";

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

/** The one page that needs no account; the web host draws it, signed in or not. */
const downloadsPath = "/downloads";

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
  /** Back from a provider's sign-in, finished by whoever started it. */
  | { kind: "connection"; user: User }
  | { kind: "connection-signed-out" }
  /** Replace the location inside the shell. */
  | { kind: "redirect"; href: string }
  /** The public downloads page, drawn by the web host. */
  | { kind: "downloads" }
  /** A workspace page in the shell's frame: an Expo route, or a detailed Finance tool (`web`). */
  | { kind: "app"; user: User; web: boolean };

const written = ({ pathname, search, hash = "" }: WrittenLocation) => `${pathname}${search}${hash}`;

/**
 * The shell's session gates. A verification or reset link wins over the
 * session; downloads open without a check; a signed-out visit goes to sign-in with its
 * return target; a signed-in visit to a sign-in or registration screen returns to that target; an
 * unfinished account goes to setup, which the shell draws; a location outside the account's
 * workspaces goes to its home; and a location nobody draws goes to the page it names, else home.
 */
export function shellGate(state: SessionState, location: WrittenLocation): ShellGate {
  const path = normalizedPath(location.pathname);
  const token = authToken(location.search);
  if (token) return { kind: "token", ...token };
  if (path === "/" && state.status === "signedIn")
    return { kind: "redirect", href: workspaceAccess(state.user).home };
  if (path === downloadsPath) return { kind: "downloads" };
  if (state.status === "checking") return { kind: "checking" };
  if (state.status === "unavailable") return { kind: "unavailable" };
  if (state.status === "signedOut") {
    if (path === finishConnectionPath) return { kind: "connection-signed-out" };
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
  if (path === finishConnectionPath) return { kind: "connection", user };
  const unfinished = user.setup.status === "not_started" || user.setup.status === "in_progress";
  if (unfinished && path !== setupPath) return { kind: "redirect", href: setupPath };
  if (path === setupPath) return { kind: "setup", user };
  if (!access.opens(written(location))) return { kind: "redirect", href: access.home };
  if (owns(path, location.search)) return { kind: "app", user, web: false };
  if (webOwns(path)) return { kind: "app", user, web: true };
  return { kind: "redirect", href: recoveredHref(path) ?? access.home };
}
