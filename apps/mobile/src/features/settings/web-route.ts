import {
  parseDestination,
  type SettingsSection,
  settingsDestinationHref,
} from "@personal-os/client-features/navigation";
import { idSchema } from "@personal-os/domain";
import type { SettingsDestinationId } from "./navigation";

/**
 * Settings in the browser (NOH-158, inventory package 20). Expo renders the canonical
 * `/settings?page[&subpage][&review]` addresses with the iPhone Settings screens and keeps the
 * address canonical: an Expo screen address with a canonical form (`/settings/profile`,
 * `/settings/mail/rule?id=`) is an alias of it. The Mac app's own pages (`desktop-app`) are drawn
 * by the web host inside the same frame.
 */
export type ExpoSettingsTarget =
  | { screen: ExpoSettingsScreen }
  | { screen: "notification-help" }
  | { screen: "completed-outcomes" }
  | { screen: "ritual-editor"; kind: "morning" | "evening" }
  | { screen: "mail-rule"; id: string }
  /** Desktop App, its notifications, pet and wallpaper, and active cards. */
  | { screen: "desktop-app" }
  /** A section the web page itself replaces with another, such as Appearance with Profile. */
  | { screen: "redirect"; href: string };

export type ExpoSettingsScreen =
  | "profile"
  | "connections"
  | "agent-settings"
  | "security"
  | "workspace-access"
  | "invitations"
  | "activity"
  | "goals"
  | "memory"
  | "rituals"
  | "ritual-history"
  | "calendar"
  | "tasks"
  | "mail"
  | "finances"
  | "texting";

const desktopApp: ExpoSettingsTarget = { screen: "desktop-app" };

/** The Expo screen for each canonical section. */
const sectionTargets: Readonly<Record<SettingsSection, ExpoSettingsTarget>> = {
  profile: { screen: "profile" },
  // The setup guide itself, replayed.
  setup: { screen: "redirect", href: "/setup?replay=1" },
  connections: { screen: "connections" },
  "agent-settings": { screen: "agent-settings" },
  // The Agents page lists every connected app itself.
  "agent-connections": {
    screen: "redirect",
    href: "/settings?page=connections&subpage=agent-settings",
  },
  security: { screen: "security" },
  // Signed-in devices are the first section of the Security screen, as on iPhone.
  sessions: { screen: "security" },
  "workspace-access": { screen: "workspace-access" },
  invitations: { screen: "invitations" },
  activity: { screen: "activity" },
  goals: { screen: "goals" },
  "completed-outcomes": { screen: "completed-outcomes" },
  memory: { screen: "memory" },
  rituals: { screen: "rituals" },
  "ritual-morning": { screen: "ritual-editor", kind: "morning" },
  "ritual-evening": { screen: "ritual-editor", kind: "evening" },
  "ritual-history": { screen: "ritual-history" },
  calendar: { screen: "calendar" },
  tasks: { screen: "tasks" },
  mail: { screen: "mail" },
  finances: { screen: "finances" },
  texting: { screen: "texting" },
  // The web page has no Appearance page (nohmi follows the system theme) and opens Profile.
  appearance: { screen: "redirect", href: "/settings?page=profile" },
  desktop: desktopApp,
  notifications: desktopApp,
  pet: desktopApp,
  wallpaper: desktopApp,
  "active-cards": desktopApp,
};

const destinationKeys = new Set(["page", "subpage", "section", "review", "reviewRule"]);

/**
 * The Settings destination a `/settings` query names, or undefined when it is not Settings. Keys
 * that name no page, such as a connector's result, do not change which page opens.
 */
function settingsDestination(search: string | URLSearchParams) {
  const params = new URLSearchParams(
    [...new URLSearchParams(search)].filter(([key]) => destinationKeys.has(key)),
  );
  const parsed = parseDestination(params.size ? `/settings?${params}` : "/settings");
  return parsed.status === "valid" && parsed.destination.family === "settings"
    ? parsed.destination
    : undefined;
}

/**
 * The Expo screen for a `/settings` query, or undefined when it names none. A connector's return
 * opens Connections, where its result is confirmed (`useConnectionReturn`). A review other than a
 * mail rule opens the section it was written for.
 */
export function expoSettingsTarget(
  search: string | URLSearchParams = "",
  desktop = false,
): ExpoSettingsTarget | undefined {
  const destination = settingsDestination(search);
  if (!destination) return undefined;
  const { section, review } = destination;
  if (section === "notifications" && !desktop) return { screen: "notification-help" };
  if (review === undefined) return sectionTargets[section];
  const rule = section === "mail" && review.startsWith("mail-rule:") ? review.slice(10) : "";
  return idSchema.safeParse(rule).success
    ? { screen: "mail-rule", id: rule }
    : sectionTargets[section];
}

/** The Expo destination row a target belongs to, for the browser's Settings list. */
export function settingsTargetOwner(target: ExpoSettingsTarget): SettingsDestinationId | undefined {
  switch (target.screen) {
    case "notification-help":
    case "desktop-app":
      return undefined;
    case "agent-settings":
    case "workspace-access":
      return "agents";
    case "invitations":
      return "security";
    case "completed-outcomes":
      return "goals";
    case "ritual-editor":
    case "ritual-history":
      return "rituals";
    case "mail-rule":
      return "mail";
    case "redirect":
      return "profile";
    default:
      return target.screen;
  }
}

/**
 * Expo Settings screen addresses with no canonical form (record editors and iPhone-only pages):
 * Expo serves them with any query, like `/task-editor`. iPhone notification policies and
 * Widgets & Siri have no browser screen and are not listed.
 */
export const settingsScreenPaths: ReadonlySet<string> = new Set([
  "/settings/friends",
  "/settings/friends/person",
  "/settings/workspace-tour",
  "/settings/guidance",
  "/settings/guide",
  "/settings/agents/setup",
  // The old setup guide, which redirects to the page above.
  "/settings/agents/guide",
  "/settings/agents/app",
  "/settings/agents/key",
  "/settings/agents/upkeep",
  "/settings/agents/turn-on",
  "/settings/agents/automation",
  "/settings/agents/automation-new",
  "/settings/agents/automation-edit",
  "/settings/agents/reviews",
  "/settings/agents/policy",
  "/settings/devices",
  "/settings/devices/computer",
  "/settings/devices/files",
  "/settings/devices/access",
  "/settings/devices/add",
  "/settings/cloud-storage",
  "/settings/cloud-storage/account",
  "/settings/cloud-storage/access",
  "/settings/cloud-storage/add",
  "/settings/cloud-storage/change",
  "/settings/cloud-storage/files",
  "/settings/cloud-storage/reach",
  "/settings/security/device",
  "/settings/security/create-invitation",
  "/settings/security/delete-account",
  "/settings/calendar/new",
  "/settings/calendar/source",
  "/settings/connections/account",
  "/settings/finances/payroll",
  "/settings/finances/profile",
  "/settings/goals/edit",
  "/settings/mail/rule-new",
  // A ritual kind or mail rule the canonical form cannot name still opens its screen.
  "/settings/rituals/edit",
  "/settings/mail/rule",
  // Retired iPhone pages that redirect to Settings.
  "/settings/app",
  "/settings/personal",
  "/settings/workspaces",
]);

/** Expo screen addresses (no query) whose content is one canonical Settings section. */
const pathSections: Readonly<Record<string, SettingsSection>> = {
  "/memory": "memory",
  "/settings/profile": "profile",
  "/settings/connections": "connections",
  "/settings/agents": "agent-settings",
  "/settings/agents/connected": "agent-connections",
  "/settings/agents/access": "workspace-access",
  "/settings/security": "security",
  "/settings/security/invitations": "invitations",
  "/settings/activity": "activity",
  "/settings/goals": "goals",
  "/settings/rituals": "rituals",
  "/settings/rituals/history": "ritual-history",
  "/settings/calendar": "calendar",
  "/settings/tasks": "tasks",
  "/settings/mail": "mail",
  "/settings/finances": "finances",
  "/settings/texting": "texting",
  // The iPhone notification policies have no browser screen; the web page decides per host.
  "/settings/notifications": "notifications",
};

/**
 * The canonical Settings address for an Expo screen address, or undefined. Only the keys a
 * screen reads are accepted: `kind` on the ritual editor and `id` on a mail rule.
 */
export function expoSettingsAlias(
  path: string,
  search: string | URLSearchParams = "",
): string | undefined {
  const params = new URLSearchParams(search);
  const one = (key: string) => (params.getAll(key).length === 1 ? params.get(key) : null);
  if (path === "/settings/rituals/edit") {
    const kind = params.size === 0 ? "morning" : params.size === 1 ? one("kind") : null;
    return kind === "morning" || kind === "evening"
      ? settingsDestinationHref({ family: "settings", section: `ritual-${kind}` })
      : undefined;
  }
  if (path === "/settings/mail/rule") {
    const id = params.size === 1 ? one("id") : null;
    return id && idSchema.safeParse(id).success
      ? settingsDestinationHref({ family: "settings", section: "mail", review: `mail-rule:${id}` })
      : undefined;
  }
  const section = pathSections[path];
  return section && params.size === 0
    ? settingsDestinationHref({ family: "settings", section })
    : undefined;
}

/** Whether Expo renders a Settings location (trailing slash already stripped). */
export function isExpoSettingsRoute(path: string, search: string | URLSearchParams = ""): boolean {
  if (path === "/settings") return expoSettingsTarget(search) !== undefined;
  return settingsScreenPaths.has(path);
}
