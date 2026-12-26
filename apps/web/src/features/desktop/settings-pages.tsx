import type { User } from "@personal-os/domain";
import { isTauri } from "@tauri-apps/api/core";
import { Navigate, useLocation } from "react-router-dom";
import { lazyPage } from "@/components/lazy-page";
import { SettingsPageLayout } from "@/features/settings/settings-layout";
import { SettingsFeedbackContext } from "@/lib/settings-feedback";

const ActiveCardsSettings = lazyPage(() =>
  import("../active-cards/settings.js").then((module) => module.ActiveCardsSettings),
);
const DesktopDownloads = lazyPage(() =>
  import("./downloads.js").then((module) => module.DesktopDownloads),
);
const DesktopSettingsPanel = lazyPage(() =>
  import("./settings.js").then((module) => module.DesktopSettingsPanel),
);
const WallpaperSettings = lazyPage(() =>
  import("./wallpaper-settings.js").then((module) => module.WallpaperSettings),
);

/** Settings that belong to the Mac app, by the `page` their address names. */
const titles = {
  desktop: "Desktop App",
  notifications: "Notifications",
  pet: "Desktop Pet",
  wallpaper: "Wallpaper",
  "active-cards": "Active cards",
} as const;

type DesktopSettingsSection = keyof typeof titles;

/** Workspaces whose Mac notifications have a page of their own, under Notifications. */
const workspaces = {
  calendar: "Calendar",
  tasks: "Tasks",
  mail: "Mail",
  finances: "Finances",
} as const;

type NotificationWorkspace = keyof typeof workspaces;

const isWorkspace = (value: string | null): value is NotificationWorkspace =>
  value !== null && Object.hasOwn(workspaces, value);

const isSection = (page: string | null): page is DesktopSettingsSection =>
  page !== null && Object.hasOwn(titles, page);

/**
 * The Mac app's own Settings pages, at `/settings?page=…`. A browser has only the download page
 * and active cards; the others lead there. `workspace` beside Notifications opens that
 * workspace's own choices.
 */
export function DesktopSettingsPages({ user }: { user: User }) {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const page = params.get("page");
  const workspace = params.get("workspace");
  const section = isSection(page) ? page : "desktop";
  if (!isTauri() && section !== "desktop" && section !== "active-cards")
    return <Navigate replace to="/settings?page=desktop" />;
  if (section === "notifications" && isWorkspace(workspace))
    return (
      <SettingsFeedbackContext.Provider value={true}>
        <SettingsPageLayout key={workspace} title={workspaces[workspace]}>
          <DesktopSettingsPanel section={workspace} />
        </SettingsPageLayout>
      </SettingsFeedbackContext.Provider>
    );
  return (
    <SettingsFeedbackContext.Provider value={true}>
      <SettingsPageLayout key={section} title={titles[section]}>
        <SectionBody section={section} user={user} />
      </SettingsPageLayout>
    </SettingsFeedbackContext.Provider>
  );
}

function SectionBody({ section, user }: { section: DesktopSettingsSection; user: User }) {
  if (section === "active-cards") return <ActiveCardsSettings ownerId={user.id} />;
  if (section === "wallpaper") return <WallpaperSettings />;
  return isTauri() ? <DesktopSettingsPanel section={section} /> : <DesktopDownloads />;
}
