import type { TodayDestination } from "./today.js";
import {
  type FamilyParse,
  href,
  invalid,
  isId,
  isToken,
  readKeys,
  unmodeled,
  valid,
} from "./url.js";

/**
 * Settings destination. Canonical: `/settings?page=<page>[&subpage=<child>][&review=]`, the form
 * the web Settings page rewrites every link into (`apps/web/src/app.tsx`, `SettingsPageContent`).
 * Legacy: `?section=<id>`, the section aliases (`account`, `calendars`, `agents`, `automations`,
 * `motives`, `ritual-data`), `?section=mail&reviewRule=<id>`, and the top-level `/activity`,
 * `/goals`, `/motives` and `/automations` paths. `?section=reviews` is the decision queue.
 * Redirects that depend on the host or the account (wallpaper, pet and notifications outside the
 * desktop app, invitations without permission) stay with the Settings screen.
 */
export const settingsSections = [
  "profile",
  "connections",
  "security",
  "activity",
  "goals",
  "memory",
  "rituals",
  "calendar",
  "tasks",
  "mail",
  "finances",
  "appearance",
  "notifications",
  "active-cards",
  "texting",
  "wallpaper",
  "desktop",
  "pet",
  "ritual-morning",
  "ritual-evening",
  "ritual-history",
  "completed-outcomes",
  "setup",
  "agent-settings",
  "agent-connections",
  "workspace-access",
  "sessions",
  "invitations",
] as const;
export type SettingsSection = (typeof settingsSections)[number];

/** Child pages and the page that holds them; mirrors `settingsParents` in the web app. */
export const settingsSectionParents: Readonly<Partial<Record<SettingsSection, SettingsSection>>> = {
  setup: "profile",
  "ritual-morning": "rituals",
  "ritual-evening": "rituals",
  "ritual-history": "rituals",
  "completed-outcomes": "goals",
  "agent-settings": "connections",
  "agent-connections": "connections",
  "workspace-access": "security",
  sessions: "security",
  invitations: "security",
};

const aliases: Readonly<Record<string, SettingsSection>> = {
  account: "profile",
  calendars: "calendar",
  agents: "workspace-access",
  automations: "workspace-access",
  motives: "goals",
  "ritual-data": "rituals",
};

export type SettingsDestination = { family: "settings"; section: SettingsSection; review?: string };

const isSection = (value: string): value is SettingsSection =>
  settingsSections.some((section) => section === value);

/** Resolves the requested section with the web Settings precedence (`settingsRoute`). */
function requestedSection(one: Partial<Record<"page" | "subpage" | "section", string>>) {
  const { page, subpage, section } = one;
  if (subpage === "ritual-data" || section === "ritual-data") return "ritual-data";
  if (page === "motives" || (!page && section === "motives")) return "motives";
  if (page)
    return subpage && settingsSectionParents[subpage as SettingsSection] === page ? subpage : page;
  return section ?? "profile";
}

const pathSections: Readonly<Record<string, SettingsSection>> = {
  "/activity": "activity",
  "/goals": "goals",
  "/motives": "goals",
  "/automations": "workspace-access",
};

export function parseSettingsDestination(
  path: string,
  params: URLSearchParams,
): FamilyParse<SettingsDestination | TodayDestination> | undefined {
  const legacy = pathSections[path];
  if (legacy) return params.size ? unmodeled() : valid({ family: "settings", section: legacy });
  if (path !== "/settings") return undefined;
  const read = readKeys(params, ["page", "subpage", "section", "review", "reviewRule"]);
  if (read === "unmodeled") return unmodeled();
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  const requested = requestedSection(read.one);
  const { review, reviewRule } = read.one;
  if (requested === "reviews") {
    return review === undefined && reviewRule === undefined
      ? valid({ family: "today", screen: "decisions" })
      : unmodeled();
  }
  const section = aliases[requested] ?? (isSection(requested) ? requested : undefined);
  if (!section) return invalid("unknown-section");
  if (reviewRule !== undefined) {
    if (section !== "mail" || review !== undefined) return unmodeled();
    return isId(reviewRule)
      ? valid({ family: "settings", section, review: `mail-rule:${reviewRule}` })
      : invalid("malformed-id");
  }
  if (review !== undefined && !isToken(review)) return invalid("malformed-value");
  return valid(
    review === undefined
      ? { family: "settings", section }
      : { family: "settings", section, review },
  );
}

export function settingsDestinationHref(destination: SettingsDestination): string {
  const parent = settingsSectionParents[destination.section];
  return href("/settings", [
    ["page", parent ?? destination.section],
    ["subpage", parent ? destination.section : undefined],
    ["review", destination.review],
  ]);
}
