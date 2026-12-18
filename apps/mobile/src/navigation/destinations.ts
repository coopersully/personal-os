import {
  type Destination,
  destinationHref,
  financeActionTarget,
  parseDestination,
  type SettingsDestination,
} from "@personal-os/client-features/navigation";
import { taskEditorRoute } from "@personal-os/client-features/tasks";
import type { Href } from "expo-router";
import type { NativeLink } from "../features/links/parse";

/**
 * Expo Router adapter for the shared navigation destinations (NOH-145). In the browser, Expo
 * Router serves the canonical web paths, so a destination becomes its canonical path and query.
 * On iPhone, record destinations open their native screens.
 */
export type ExpoRouteHref = { pathname: string; params: Record<string, string | string[]> };

function routeOf(href: string): ExpoRouteHref {
  const url = new URL(href, "https://nohmi.invalid");
  const params: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    params[key] = values.length === 1 ? (values[0] as string) : values;
  }
  return { pathname: url.pathname, params };
}

/** The Expo Router href for a destination's canonical browser path. */
export function expoBrowserHref(destination: Destination): Href {
  return routeOf(destinationHref(destination)) as Href;
}

/**
 * Rebuilds the written location from Expo Router's pathname and search parameters, so it can be
 * parsed with `parseDestination` or `dispatch`. Repeated keys keep their order.
 */
export function expoLocation(
  pathname: string,
  params: Readonly<Record<string, string | string[] | undefined>>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) search.append(key, item);
  }
  return search.size ? `${pathname}?${search}` : pathname;
}

const screen = (pathname: string, params: Record<string, string> = {}): NativeLink => ({
  kind: "screen",
  href: { pathname, params } as Href,
});

/**
 * Native Settings screens for each canonical Settings section (NOH-158). A child page opens its
 * own native screen where one exists, otherwise the screen that holds it: signed-in devices live
 * on Security, and setup on Profile. The Mac-only pages (wallpaper, desktop, pet) have no iPhone
 * screen.
 */
const settingsScreens: Readonly<Record<SettingsDestination["section"], string | null>> = {
  profile: "/settings/profile",
  setup: "/settings/profile",
  connections: "/settings/connections",
  "agent-settings": "/settings/agents",
  "agent-connections": "/settings/agents/connected",
  security: "/settings/security",
  sessions: "/settings/security",
  "workspace-access": "/settings/agents/access",
  invitations: "/settings/security/invitations",
  activity: "/settings/activity",
  goals: "/settings/goals",
  memory: "/memory",
  "completed-outcomes": "/settings/goals",
  rituals: "/settings/rituals",
  "ritual-morning": "/settings/rituals/edit",
  "ritual-evening": "/settings/rituals/edit",
  "ritual-history": "/settings/rituals/history",
  calendar: "/settings/calendar",
  tasks: "/settings/tasks",
  mail: "/settings/mail",
  finances: "/settings/finances",
  // nohmi follows the system theme, so the old Appearance page opens Settings itself.
  appearance: "/settings",
  notifications: "/settings/notifications",
  texting: "/settings/texting",
  "active-cards": null,
  wallpaper: null,
  desktop: null,
  pet: null,
};

function nativeSettings({ section, review }: SettingsDestination): NativeLink {
  const mailRule = section === "mail" && review?.startsWith("mail-rule:") && review.slice(10);
  if (mailRule) return screen("/settings/mail/rule", { id: mailRule });
  if (section === "ritual-morning") return screen("/settings/rituals/edit", { kind: "morning" });
  if (section === "ritual-evening") return screen("/settings/rituals/edit", { kind: "evening" });
  const pathname = settingsScreens[section];
  return pathname ? screen(pathname) : { kind: "unsupported" };
}

/** Where a destination opens in the iPhone app; `unsupported` when it has no native screen. */
export function nativeDestination(destination: Destination): NativeLink {
  switch (destination.family) {
    case "tasks": {
      if (destination.kind !== "record") break;
      const { pathname, params } = taskEditorRoute(destination.record);
      return screen(pathname, params);
    }
    case "calendar":
      if (destination.event) return screen("/calendar-event", { id: destination.event });
      break;
    case "finances":
      if (
        destination.section === "overview" &&
        destination.review &&
        financeActionTarget(destination.review)
      )
        return screen("/finances/assistant", { view: "For you", review: destination.review });
      if (destination.section === "transactions" && destination.transactionId)
        return screen("/finance-transaction", { id: destination.transactionId });
      break;
    case "mail":
      // Mail has no conversation route; the shell reads the conversation and shows the reader.
      if (destination.thread) return { kind: "conversation", id: destination.thread };
      break;
    case "settings":
      return nativeSettings(destination);
    case "today":
      if (destination.screen === "today") return screen("/today");
      if (destination.screen === "messages") return screen("/messages");
      return screen(destination.workspace ? `/${destination.workspace}/decisions` : "/reviews");
  }
  return { kind: "unsupported" };
}

/** Maps a same-origin nohmi URL to its native screen, or null when it names no destination. */
export function nativeDestinationForUrl(url: string, appOrigin: string): NativeLink | null {
  const parsed = parseDestination(url, { origin: appOrigin });
  return parsed.status === "valid" ? nativeDestination(parsed.destination) : null;
}
