import { type AccountSetupWorkspace, hasFullAccess, type User } from "@personal-os/domain";
import { normalizedPath, placeholderOrigin, resolveUrl } from "./url.js";

/**
 * What an account may open, for every client. The API enforces the same grants; this only keeps
 * people from being shown, or sent to, a place that would refuse them.
 */
export type WorkspaceAccess = {
  /** Every workspace, and with them Today, Messages, Memory and the other shared pages. */
  full: boolean;
  /** Where the account lands: Today, or its own workspace when it has no Today. */
  home: string;
  /** Whether the account has this workspace. Today (`today` or `index`) needs full access. */
  includes: (workspace: string) => boolean;
  /** Whether a location (path and query) belongs to this account. */
  opens: (location: string) => boolean;
};

/** Settings an account without full access keeps, by browser page and by Expo path segment. */
const accountSettings: ReadonlySet<string> = new Set([
  "profile",
  "account",
  "security",
  "sessions",
  "workspace-access",
  "connections",
  "guide",
  "agents",
  "agent-settings",
  "agent-connections",
  "automations",
  "desktop",
]);
/** iPhone alerts and widgets. The browser's Notifications page covers Mail and reminders too. */
const deviceSettings: ReadonlySet<string> = new Set(["notifications", "widgets"]);

const publicPaths: ReadonlySet<string> = new Set([
  "/",
  "/downloads",
  "/login",
  "/signup",
  "/forgot-password",
  "/sign-in",
  "/setup",
  "/permissions",
  "/automations",
  // The iPhone's Go to and Search pages list only what the account may open.
  "/go-to",
  "/search",
]);

const isFinancePath = (path: string) =>
  path === "/finances" || path.startsWith("/finances/") || path.startsWith("/finance-");

function opensLimited(workspaces: readonly AccountSetupWorkspace[], location: string): boolean {
  const url = resolveUrl(location, placeholderOrigin);
  if (!url || url.origin !== placeholderOrigin) return false;
  const path = normalizedPath(url.pathname);
  const finances = workspaces.includes("finances");
  if (isFinancePath(path)) return finances;
  if (publicPaths.has(path)) return true;
  const [root, segment] = path.slice(1).split("/");
  if (root !== "settings") return false;
  const settings = (page: string) => accountSettings.has(page) || (page === "finances" && finances);
  if (segment === "guidance") return finances && url.searchParams.get("domain") === "finances";
  if (segment) return settings(segment) || deviceSettings.has(segment);
  const pages = ["page", "subpage", "section"].flatMap((key) => url.searchParams.getAll(key));
  return pages.every(settings);
}

export function workspaceAccess(
  user: Pick<User, "workspaces"> | null | undefined,
): WorkspaceAccess {
  const workspaces = user?.workspaces;
  if (workspaces === undefined || hasFullAccess(workspaces))
    return { full: true, home: "/today", includes: () => true, opens: () => true };
  return {
    full: false,
    home: workspaces.includes("finances") ? "/finances" : "/settings?page=profile",
    includes: (workspace) => workspaces.some((item) => item === workspace),
    opens: (location) => opensLimited(workspaces, location),
  };
}
