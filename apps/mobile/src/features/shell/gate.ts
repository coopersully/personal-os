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
 * Web pages that need no account check from the shell: the public landing page, registration,
 * desktop downloads and the error preview. The web host renders them, signed in or not.
 */
const publicWebPaths: ReadonlySet<string> = new Set(["/", "/signup", "/downloads", "/dev/errors"]);

export type ShellGate =
  | { kind: "checking" }
  | { kind: "unavailable" }
  | { kind: "token"; screen: "verify-email" | "reset-password"; token: string }
  | { kind: "sign-in" }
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
 * return target; a signed-in visit to a sign-in screen returns to that target; an unfinished
 * account goes to setup; and a location Expo does not own opens in the web host.
 */
export function shellGate(state: SessionState, location: WrittenLocation): ShellGate {
  const path = normalizedPath(location.pathname);
  const token = authToken(location.search);
  if (token) return { kind: "token", ...token };
  if (path === "/" && state.status === "signedIn") return { kind: "redirect", href: "/today" };
  if (publicWebPaths.has(path)) return { kind: "web" };
  if (state.status === "checking") return { kind: "checking" };
  if (state.status === "unavailable") return { kind: "unavailable" };
  if (state.status === "signedOut") {
    if (shellSignInPaths.has(path)) return { kind: "sign-in" };
    return { kind: "redirect", href: signInHref(written(location)) };
  }
  if (state.status !== "signedIn") return { kind: "checking" };
  const user = state.user;
  if (shellSignInPaths.has(path)) {
    const next =
      navigationReturnTarget(new URLSearchParams(location.search).get("next")) ?? "/today";
    return { kind: "redirect", href: next };
  }
  const unfinished = user.setup.status === "not_started" || user.setup.status === "in_progress";
  if (unfinished && path !== "/setup") return { kind: "redirect", href: "/setup" };
  if (!owns(path, location.search)) return { kind: "web" };
  return { kind: "app", user };
}
