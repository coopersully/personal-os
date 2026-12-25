import {
  invalidTaskDestinationRecovery,
  staleTaskDestinationRecovery,
} from "../tasks/destination.js";
import {
  type CalendarDestination,
  calendarDestinationHref,
  parseCalendarDestination,
} from "./calendar.js";
import {
  type FinanceDestination,
  financeDestinationHref,
  parseFinanceDestination,
} from "./finances.js";
import { type MailDestination, mailDestinationHref, parseMailDestination } from "./mail.js";
import {
  parseSettingsDestination,
  type SettingsDestination,
  settingsDestinationHref,
} from "./settings.js";
import {
  isAuthenticationPath,
  parseShellDestination,
  type ShellDestination,
  shellDestinationHref,
} from "./shell.js";
import { parseTasksDestination, type TasksDestination, tasksDestinationHref } from "./tasks.js";
import { parseTodayDestination, type TodayDestination, todayDestinationHref } from "./today.js";
import {
  type FamilyParse,
  type NavigationFamily,
  type NavigationInvalidReason,
  type NavigationRecovery,
  normalizedPath,
  placeholderOrigin,
  resolveUrl,
  unavailableLinkNotice,
} from "./url.js";

/** One typed address for every route family in the inventory. */
export type Destination =
  | TasksDestination
  | CalendarDestination
  | MailDestination
  | FinanceDestination
  | TodayDestination
  | SettingsDestination
  | ShellDestination;

/**
 * - `canonical`: the written URL is the destination's href.
 * - `legacy`: an alias, older key or key order; adapters replace it with the canonical href.
 * - `screen` / `presentation`: see `FamilyParse`; adapters keep the written URL.
 */
export type DestinationShape = "canonical" | "legacy" | "screen" | "presentation";

export type DestinationParseResult =
  | {
      status: "valid";
      destination: Destination;
      shape: DestinationShape;
      /** The canonical href, without the fragment. */
      href: string;
      /** The written fragment, including `#`, or an empty string. */
      hash: string;
    }
  | {
      status: "invalid";
      family: NavigationFamily | null;
      reason: NavigationInvalidReason;
      recovery: NavigationRecovery;
    }
  /** A path or key outside the typed contract; it is kept exactly as written. */
  | { status: "unmodeled"; family: NavigationFamily | null };

/** The serialized form of a destination. Always a relative path, so it stays on this origin. */
export function destinationHref(destination: Destination): string {
  switch (destination.family) {
    case "tasks":
      return tasksDestinationHref(destination);
    case "calendar":
      return calendarDestinationHref(destination);
    case "mail":
      return mailDestinationHref(destination);
    case "finances":
      return financeDestinationHref(destination);
    case "today":
      return todayDestinationHref(destination);
    case "settings":
      return settingsDestinationHref(destination);
    case "shell":
      return shellDestinationHref(destination);
  }
}

const familyRoots: Record<NavigationFamily, string> = {
  tasks: invalidTaskDestinationRecovery.href,
  calendar: "/calendar",
  mail: "/mail",
  finances: "/finances",
  today: "/today",
  settings: "/settings?page=profile",
  shell: "/today",
};

/** The defined result for input that is not a valid destination of `family`. */
export function invalidDestinationRecovery(family: NavigationFamily | null): NavigationRecovery {
  if (family === "tasks") return invalidTaskDestinationRecovery;
  return { href: familyRoots[family ?? "today"], notice: unavailableLinkNotice };
}

type Parser = (path: string, params: URLSearchParams) => FamilyParse<Destination> | undefined;

// Today owns `/{workspace}/decisions` and `/{workspace}/messages`, so it is consulted first.
const parsers: ReadonlyArray<readonly [NavigationFamily, Parser]> = [
  ["today", parseTodayDestination],
  ["tasks", parseTasksDestination],
  ["calendar", parseCalendarDestination],
  ["mail", parseMailDestination],
  ["finances", parseFinanceDestination],
  ["settings", parseSettingsDestination],
  ["shell", (path, params) => parseShellDestination(path, params, navigationReturnTarget)],
];

function sameEntries(left: URLSearchParams, right: URLSearchParams) {
  const a = [...left];
  const b = [...right];
  return (
    a.length === b.length && a.every(([key, value], i) => b[i]?.[0] === key && b[i]?.[1] === value)
  );
}

/**
 * Parses any nohmi location: a relative path, or an absolute URL on `origin`. The result is a
 * typed destination with its canonical href, a defined recovery, or `unmodeled` for addresses the
 * contract leaves to the compatibility renderer.
 */
export function parseDestination(
  input: string | URL,
  options: { origin?: string } = {},
): DestinationParseResult {
  const base = options.origin ?? placeholderOrigin;
  const url = resolveUrl(input, base);
  if (!url || url.origin !== new URL(base).origin || url.username || url.password)
    return {
      status: "invalid",
      family: null,
      reason: "foreign-origin",
      recovery: invalidDestinationRecovery(null),
    };
  const path = normalizedPath(url.pathname);
  for (const [family, parse] of parsers) {
    const parsed = parse(path, url.searchParams);
    if (!parsed) continue;
    if (parsed.status === "unmodeled") return { status: "unmodeled", family };
    if (parsed.status === "invalid")
      return {
        status: "invalid",
        family,
        reason: parsed.reason,
        recovery: invalidDestinationRecovery(family),
      };
    const href = destinationHref(parsed.destination);
    const canonical = new URL(href, placeholderOrigin);
    const shape: DestinationShape =
      parsed.hold ??
      (canonical.pathname === url.pathname && sameEntries(canonical.searchParams, url.searchParams)
        ? "canonical"
        : "legacy");
    return { status: "valid", destination: parsed.destination, shape, href, hash: url.hash };
  }
  return { status: "unmodeled", family: null };
}

/** What an adapter does with the location it is showing. */
export type NavigationResolution =
  { action: "stay" } | { action: "redirect"; href: string; notice?: string };

/** The Expo editor's address with no record in it, which is the New task page. */
function isNewTaskPage(location: string) {
  const url = resolveUrl(location, placeholderOrigin);
  return !!url && normalizedPath(url.pathname) === "/task-editor" && !url.searchParams.has("id");
}

/** Bare `/settings`: the Settings list on a narrow Expo screen, and Profile beside it on a wide one. */
function isSettingsList(location: string) {
  const url = resolveUrl(location, placeholderOrigin);
  return !!url && normalizedPath(url.pathname) === "/settings" && !url.search;
}

/**
 * Normalizes the current location the same way on both router adapters: legacy shapes become
 * their canonical href (fragment kept), invalid input goes to its recovery with a notice, and
 * canonical or unmodeled locations stay. `keepScreens` is true on the Expo host, which serves
 * screen addresses such as `/task-editor`; the Vite host has no route for them and redirects to
 * the canonical browser form.
 */
export function resolveNavigation(
  location: string,
  options: { keepScreens: boolean },
): NavigationResolution {
  const parsed = parseDestination(location);
  if (parsed.status === "unmodeled") return { action: "stay" };
  if (parsed.status === "invalid") {
    if (options.keepScreens && parsed.reason === "missing-record" && isNewTaskPage(location))
      return { action: "stay" };
    return { action: "redirect", href: parsed.recovery.href, notice: parsed.recovery.notice };
  }
  if (
    parsed.shape === "canonical" ||
    parsed.shape === "presentation" ||
    (options.keepScreens && (parsed.shape === "screen" || isSettingsList(location)))
  )
    return { action: "stay" };
  return { action: "redirect", href: `${parsed.href}${parsed.hash}` };
}

/**
 * Re-derives a sign-in return target from `next`. Unsafe input (another origin, `//`, a
 * backslash, a control character, `/` or a sign-in screen) returns null so the caller uses its
 * default. A typed destination returns its canonical href with the fragment, an invalid one its
 * recovery href, and anything else the local path exactly as written. Written forms that hold
 * view state (`presentation`) are also kept as written.
 */
export function navigationReturnTarget(next: string | null | undefined): string | null {
  if (!next?.startsWith("/") || next.startsWith("//")) return null;
  const url = resolveUrl(next, placeholderOrigin);
  if (!url || url.origin !== placeholderOrigin || url.pathname.startsWith("//")) return null;
  const path = normalizedPath(url.pathname);
  if (path === "/" || isAuthenticationPath(path)) return null;
  const written = `${url.pathname}${url.search}${url.hash}`;
  const parsed = parseDestination(written);
  if (parsed.status === "invalid") return parsed.recovery.href;
  if (parsed.status === "unmodeled" || parsed.shape === "presentation") return written;
  return `${parsed.href}${parsed.hash}`;
}

/** The sign-in screen that returns to `location` (path, query and fragment) afterwards. */
export function signInHref(location: string): string {
  const next = navigationReturnTarget(location);
  return next ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

const staleNotices = {
  event: "This event is no longer available.",
  thread: "This conversation is no longer available.",
  transaction: "This transaction is no longer available.",
  message: "This message is no longer available.",
} as const;

/**
 * The defined result for a destination whose record could not be read. 404 and 410 (deleted or
 * unknown) and 403 (no longer accessible) recover to the same view without the record, with a
 * notice; any other failure, or a destination without a record, returns null so the caller keeps
 * its retry state.
 */
export function staleDestinationRecovery(
  destination: Destination,
  status: number | undefined,
): NavigationRecovery | null {
  if (status !== 403 && status !== 404 && status !== 410) return null;
  if (destination.family === "tasks")
    return destination.kind === "record"
      ? staleTaskDestinationRecovery(destination.record, status)
      : null;
  if (destination.family === "calendar" && destination.event) {
    const { event: _event, ...rest } = destination;
    return { href: calendarDestinationHref(rest), notice: staleNotices.event };
  }
  if (destination.family === "mail" && destination.thread) {
    const { thread: _thread, ...rest } = destination;
    return { href: mailDestinationHref(rest), notice: staleNotices.thread };
  }
  if (destination.family === "finances") {
    if (destination.section === "transactions" && destination.transactionId)
      return { href: "/finances/transactions", notice: staleNotices.transaction };
    if (destination.section === "chat" && destination.message)
      return { href: "/finances/chat", notice: staleNotices.message };
  }
  return null;
}
