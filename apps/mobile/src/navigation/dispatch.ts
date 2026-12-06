import { normalizedPath, resolveNavigation } from "@personal-os/client-features/navigation";
import { isExpoCalendarRoute } from "../features/calendar/web-route";
import { isExpoFinanceRoute } from "../features/finances/web-route";
import { isExpoMailRoute } from "../features/mail/web-route";
import { isExpoTaskRoute } from "../features/tasks/web-route";

/**
 * The one integration-owned dispatch point for the browser host (NOH-145). `owns` decides
 * whether Expo Router renders a location; `dispatch` first normalizes the location through the
 * shared destination contract, then asks `owns` about the result. A route switches between the
 * compatibility renderer and Expo here and nowhere else: add its exact path below or widen its
 * feature guard, with the matching inventory row and parity case.
 */

/** Exact paths Expo owns with any query or fragment (inventory section B). */
export const expoPaths: ReadonlySet<string> = new Set([
  "/today",
  "/reviews",
  "/calendar-event",
  "/calendar-event-blocks",
  "/calendar-event-edit",
  "/finance-account",
  "/finance-account-duplicate",
  "/finance-account-edit",
  "/finance-automation-new",
  "/finance-automations",
  "/finance-budget-category",
  "/finance-budget-edit",
  "/finance-budget-plan",
  "/finance-cashflow",
  "/finance-chat-reference",
  "/finance-goal",
  "/finance-goal-edit",
  "/finance-goal-progress",
  "/finance-import",
  "/finance-notification",
  "/finance-reviews",
  "/finance-setup",
  "/finance-transaction",
  "/finance-transaction-edit",
  "/task-browser",
  "/task-container",
  "/task-containers",
  "/task-editor",
  "/task-preferences",
  "/messages",
  "/agent-chat",
  "/calendar/messages",
  "/finances/messages",
  "/mail/messages",
  "/tasks/messages",
  "/finances/decisions",
  "/mail/decisions",
  "/mail/managed",
  "/tasks/decisions",
  "/calendar/decisions",
]);

/** Whether Expo renders `path` (trailing slash already stripped) with `search`. */
export function owns(path: string, search: string | URLSearchParams = ""): boolean {
  const query = String(search);
  return (
    expoPaths.has(path) ||
    isExpoTaskRoute(path, query) ||
    isExpoMailRoute(path, query) ||
    isExpoCalendarRoute(path, query) ||
    isExpoFinanceRoute(path, query)
  );
}

export type ExpoDispatch = {
  owner: "expo" | "web";
  /** The location to show: the written one, or its canonical or recovery replacement. */
  href: string;
  /** True when `href` replaces the written location (use a history replace). */
  replace: boolean;
  /** The Sonner notice for a recovery, when the written location could not open. */
  notice?: string;
};

/**
 * Normalizes a written location (`path?query#fragment`) and decides who renders it. Legacy
 * shapes become canonical, invalid destinations go to their recovery, and screen addresses such
 * as `/task-editor` stay because this host serves them.
 */
export function dispatch(location: string): ExpoDispatch {
  const resolution = resolveNavigation(location, { keepScreens: true });
  const href = resolution.action === "redirect" ? resolution.href : location;
  const url = new URL(href, "https://nohmi.invalid");
  const path = normalizedPath(url.pathname);
  const result: ExpoDispatch = {
    owner: owns(path, url.search) ? "expo" : "web",
    href,
    replace: resolution.action === "redirect",
  };
  if (resolution.action === "redirect" && resolution.notice) result.notice = resolution.notice;
  return result;
}
