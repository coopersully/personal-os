import {
  navigationReturnTarget,
  normalizedPath,
  signInHref,
} from "@personal-os/client-features/navigation";
import type { User } from "@personal-os/domain";
import { owns } from "../../navigation/dispatch";
import type { SessionState } from "../auth/session";

/** The sign-in screens the Expo shell draws itself; registration still opens the web host. */
const shellSignInPaths: ReadonlySet<string> = new Set(["/login", "/forgot-password"]);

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
 * Whether the Expo shell renders a document that starts at this location: an Expo-owned route,
 * a sign-in screen it draws, or a verification or reset link. Everything else, including the
 * public landing page, registration, setup and web-only workspaces, stays with the web host.
 */
export function shellOwns({ pathname, search }: WrittenLocation): boolean {
  const path = normalizedPath(pathname);
  return shellSignInPaths.has(path) || authToken(search) !== undefined || owns(path, search);
}

export type ShellGate =
  | { kind: "checking" }
  | { kind: "unavailable" }
  | { kind: "token"; screen: "verify-email" | "reset-password"; token: string }
  | { kind: "sign-in" }
  /** Replace the location inside the shell. */
  | { kind: "redirect"; href: string }
  /** Load `href` as a new document, which the web host renders (until the step 4 loader). */
  | { kind: "handoff"; href: string }
  | { kind: "app"; user: User };

const written = ({ pathname, search, hash = "" }: WrittenLocation) => `${pathname}${search}${hash}`;

/**
 * The session gates of the web shell (`SessionApp`/`AppContent`/`AuthenticatedExperience` in
 * apps/web/src/app.tsx), decided for the Expo shell. A verification or reset link wins over the
 * session; a signed-out visit goes to sign-in with its return target; a signed-in visit to a
 * sign-in screen returns to that target; an unfinished account goes to setup; and a location
 * the shell does not own is handed to the web host.
 */
export function shellGate(state: SessionState, location: WrittenLocation): ShellGate {
  const path = normalizedPath(location.pathname);
  const token = authToken(location.search);
  if (token) return { kind: "token", ...token };
  if (state.status === "checking") return { kind: "checking" };
  if (state.status === "unavailable") return { kind: "unavailable" };
  if (state.status === "signedOut") {
    if (shellSignInPaths.has(path)) return { kind: "sign-in" };
    if (path === "/signup") return { kind: "handoff", href: written(location) };
    return { kind: "redirect", href: signInHref(written(location)) };
  }
  if (state.status !== "signedIn") return { kind: "checking" };
  const user = state.user;
  if (path === "/signup" || shellSignInPaths.has(path)) {
    const next =
      navigationReturnTarget(new URLSearchParams(location.search).get("next")) ?? "/today";
    const url = new URL(next, "https://nohmi.invalid");
    return shellOwns(url) ? { kind: "redirect", href: next } : { kind: "handoff", href: next };
  }
  if (path === "/") return { kind: "redirect", href: "/today" };
  if (user.setup.status === "not_started" || user.setup.status === "in_progress")
    return { kind: "handoff", href: "/setup" };
  if (!owns(path, location.search)) return { kind: "handoff", href: written(location) };
  return { kind: "app", user };
}
