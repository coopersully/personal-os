import { type FamilyParse, readKeys, trimTrailingSlashes, unmodeled, valid } from "./url.js";

/**
 * Shell destinations: the sign-in screens with their return target, and setup. Canonical:
 * `/login?next=<encoded path>` (written with `encodeURIComponent`, as the web gate does),
 * `/signup[?next=]`, `/forgot-password[?next=]` and `/setup`. A `next` that is not a safe local
 * destination is dropped, so sign-in falls back to its default. Verification and reset links
 * (`?verifyEmail=`, `?resetPassword=`) carry secrets and are never parsed.
 */
export const authenticationScreens = ["login", "signup", "forgot-password"] as const;
export type AuthenticationScreen = (typeof authenticationScreens)[number];

export type ShellDestination =
  | { family: "shell"; screen: AuthenticationScreen; next?: string }
  | { family: "shell"; screen: "setup" };

export function isAuthenticationPath(path: string): boolean {
  const normalized = trimTrailingSlashes(path);
  return authenticationScreens.some((screen) => `/${screen}` === normalized);
}

export function parseShellDestination(
  path: string,
  params: URLSearchParams,
  returnTarget: (next: string) => string | null,
): FamilyParse<ShellDestination> | undefined {
  if (path === "/setup")
    return params.size ? unmodeled() : valid({ family: "shell", screen: "setup" });
  if (!isAuthenticationPath(path)) return undefined;
  const screen = path.slice(1) as AuthenticationScreen;
  const read = readKeys(params, ["next"]);
  // Repeated `next` keys: the web gate reads the first, so only a single key is modeled.
  if (read === "unmodeled" || read === "ambiguous") return unmodeled();
  const next = read.one.next === undefined ? null : returnTarget(read.one.next);
  return valid(next ? { family: "shell", screen, next } : { family: "shell", screen });
}

export function shellDestinationHref(destination: ShellDestination): string {
  if (destination.screen === "setup") return "/setup";
  const base = `/${destination.screen}`;
  return destination.next ? `${base}?next=${encodeURIComponent(destination.next)}` : base;
}
