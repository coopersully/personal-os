import { normalizedPath, resolveNavigation } from "@personal-os/client-features/navigation";
import { isExpoCalendarRoute } from "../features/calendar/web-route";
import { expoFinanceAlias, isExpoFinanceRoute } from "../features/finances/web-route";
import { isExpoMailRoute } from "../features/mail/web-route";
import { expoSettingsAlias, isExpoSettingsRoute } from "../features/settings/web-route";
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
  "/finance-agent-steps",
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

const decisionWorkspaces: ReadonlySet<string> = new Set(["/calendar", "/mail", "/tasks"]);

/**
 * The Expo screen that replaces a legacy or web-only address (NOH-163), or undefined. Each alias
 * names the iPhone screen for the same content, so the browser opens it instead of the web
 * fallback: the open review queue of a workspace (`?review=open` and nothing else) opens that
 * workspace's decisions, which the web host already treats as the same page (inventory B-4,
 * W-14), Finance review and notification links open their Finance screens, and an Expo Settings
 * screen address with a canonical form (`/settings/profile`) becomes `/settings?page=…` (NOH-158).
 */
export function expoAlias(path: string, search: string | URLSearchParams = ""): string | undefined {
  const query = String(search);
  if (decisionWorkspaces.has(path)) {
    const params = new URLSearchParams(query);
    return params.size === 1 && params.getAll("review").join() === "open"
      ? `${path}/decisions`
      : undefined;
  }
  return expoFinanceAlias(path, query) ?? expoSettingsAlias(path, query);
}

/**
 * The location Expo opens for a written one: its alias when it has one (fragment kept), else the
 * location itself. The browser host routes every location it hands Expo through this.
 */
export function expoHref(location: string): string {
  const url = new URL(location, "https://nohmi.invalid");
  const alias = expoAlias(normalizedPath(url.pathname), url.search);
  return alias ? `${alias}${url.hash}` : location;
}

/** Whether Expo renders `path` (trailing slash already stripped) with `search`. */
export function owns(path: string, search: string | URLSearchParams = ""): boolean {
  const query = String(search);
  return (
    expoPaths.has(path) ||
    expoAlias(path, query) !== undefined ||
    isExpoTaskRoute(path, query) ||
    isExpoMailRoute(path, query) ||
    isExpoCalendarRoute(path, query) ||
    isExpoFinanceRoute(path, query) ||
    isExpoSettingsRoute(path, query)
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
 * shapes become canonical, invalid destinations go to their recovery, an address with an Expo
 * alias becomes that screen, and screen addresses such as `/task-editor` stay because this host
 * serves them.
 */
export function dispatch(location: string): ExpoDispatch {
  const resolution = resolveNavigation(location, { keepScreens: true });
  const resolved = resolution.action === "redirect" ? resolution.href : location;
  const href = expoHref(resolved);
  const url = new URL(href, "https://nohmi.invalid");
  const path = normalizedPath(url.pathname);
  const result: ExpoDispatch = {
    owner: owns(path, url.search) ? "expo" : "web",
    href,
    replace: resolution.action === "redirect" || href !== resolved,
  };
  if (resolution.action === "redirect" && resolution.notice) result.notice = resolution.notice;
  return result;
}
