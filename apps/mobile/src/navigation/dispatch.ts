import {
  isToken,
  normalizedPath,
  resolveNavigation,
} from "@personal-os/client-features/navigation";
import { isExpoCalendarRoute } from "../features/calendar/web-route";
import { expoFinanceAlias, isExpoFinanceRoute } from "../features/finances/web-route";
import { isExpoMailRoute } from "../features/mail/web-route";
import { expoSettingsAlias, isExpoSettingsRoute } from "../features/settings/web-route";
import { isExpoTaskRoute } from "../features/tasks/web-route";

/**
 * The one integration-owned dispatch point for the browser host (NOH-145). `owns` decides
 * whether Expo Router renders a location; `dispatch` first normalizes the location through the
 * shared destination contract, then asks `owns` about the result. Expo gains a route here and
 * nowhere else: add its exact path below or widen its feature guard, with the matching inventory
 * row and parity case.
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
  "/task-habit",
  "/task-goal",
  "/task-new",
  "/task-preferences",
  "/task-templates",
  "/messages",
  "/agent-chat",
  "/calendar/messages",
  "/finances/messages",
  "/mail/messages",
  "/tasks/messages",
  "/finances/decisions",
  "/finances/payday",
  "/finances/months",
  "/calendar/agent",
  "/calendar/chat",
  "/tasks/agent",
  "/tasks/chat",
  "/mail/decisions",
  "/mail/managed",
  "/tasks/decisions",
  "/tasks/plan",
  "/calendar/decisions",
  // Workspace pages with no feature guard of their own.
  "/finances/manage",
  "/finances/money",
  "/finances/planning",
  "/mail/chat",
  "/mail/compose",
  "/mail/mailboxes",
  "/mail/overview",
  "/tasks/project",
  "/notes",
  "/notes/pages",
  "/notes/collections",
  "/notes/page",
  "/notes/templates",
  "/notes/trash",
  "/notes/import",
  "/progress",
  "/tasks/progress",
  "/mail/progress",
  "/calendar/progress",
  "/finances/progress",
  "/notes/progress",
  // A shared Project: its people and link, and the invite a link opens.
  "/join",
  "/project-invite",
  "/project-share",
]);

const decisionWorkspaces: ReadonlySet<string> = new Set(["/calendar", "/mail", "/tasks"]);

/**
 * A workspace review link (inventory A-T7, A-C5, A-M5, W-25) opens that workspace's decisions.
 * The open queue (`review=open`) opens them as they are; the web overlay it replaced drew over the
 * page, which the decision stack does not, so other keys beside it are dropped. One review item
 * (`review=<item>`, for example `attention:<id>` or `mail-question:<id>`) is focused there, and the
 * page it was opened over is kept as `return`, the address the review closes to.
 */
function reviewAlias(path: string, params: URLSearchParams): string | undefined {
  const reviews = params.getAll("review");
  const review = reviews[0];
  if (reviews.length !== 1 || review === undefined || !isToken(review)) return undefined;
  if (review === "open") return `${path}/decisions`;
  const rest = new URLSearchParams(params);
  rest.delete("review");
  const target = new URLSearchParams({ review });
  if (rest.size) target.set("return", `${path}?${rest}`);
  return `${path}/decisions?${target}`;
}

/**
 * The managed Mail pages (inventory A-M5): the shared destination's `view=lists|setup|decisions|
 * questions` and the web reader's own `managed=lists|setup|decisions` (with `list=<id>` beside
 * `managed=lists`). Lists and setup open `/mail/managed`, decisions open `/mail/decisions`, and
 * questions open the open Mail questions on `/mail/decisions`. Any other key has no reading.
 */
function managedMailAlias(params: URLSearchParams): string | undefined {
  const keys = [...params.keys()];
  const only = (...allowed: string[]) =>
    keys.every((key) => allowed.includes(key) && params.getAll(key).length === 1);
  const page = only("view") ? params.get("view") : params.get("managed");
  if (only("view") || only("managed")) {
    if (page === "lists") return "/mail/managed";
    if (page === "setup") return "/mail/managed?view=setup";
    if (page === "decisions") return "/mail/decisions";
    if (page === "questions" && params.has("view")) return "/mail/decisions?view=questions";
  }
  const list = params.get("list");
  if (only("managed", "list") && page === "lists" && list && isToken(list))
    return `/mail/managed?${new URLSearchParams({ list })}`;
  return undefined;
}

/**
 * The Expo screen that replaces a legacy or web-only address (NOH-163), or undefined. Each alias
 * names the iPhone screen for the same content, so the browser opens it instead of the web
 * fallback: a workspace review link opens that workspace's decisions (`reviewAlias`), the managed
 * Mail pages open their Mail screens, Finance review and notification links open their Finance
 * screens, and an Expo Settings screen address with a canonical form (`/settings/profile`) becomes
 * `/settings?page=…` (NOH-158).
 */
export function expoAlias(path: string, search: string | URLSearchParams = ""): string | undefined {
  const query = String(search);
  if (decisionWorkspaces.has(path)) {
    const params = new URLSearchParams(query);
    return (
      (params.has("review") ? reviewAlias(path, params) : undefined) ??
      (path === "/mail" ? managedMailAlias(params) : undefined)
    );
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

/**
 * Whether the web host draws `path` when Expo has no screen for it: the detailed Finance tools
 * (inventory I-3) and the public downloads page.
 */
export function webOwns(path: string): boolean {
  return path === "/downloads" || path === "/finances" || path.startsWith("/finances/");
}

/**
 * Where an address nobody draws goes: its page without a query Expo cannot read, or undefined
 * when the page does not exist either.
 */
export function recoveredHref(path: string): string | undefined {
  const bare = dispatch(path);
  return bare.owner === "expo" ? bare.href : undefined;
}

export type ExpoDispatch = {
  /** `none` is an address nobody draws; the shell's gate opens `recoveredHref` or its home. */
  owner: "expo" | "web" | "none";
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
    owner: owns(path, url.search) ? "expo" : webOwns(path) ? "web" : "none",
    href,
    replace: resolution.action === "redirect" || href !== resolved,
  };
  if (resolution.action === "redirect" && resolution.notice) result.notice = resolution.notice;
  return result;
}
