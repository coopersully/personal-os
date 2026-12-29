import { type Href, Redirect, router, useLocalSearchParams, usePathname } from "expo-router";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";
import { BackLink } from "../../components/back-link";
import { HeaderRoom, useHeaderRoom } from "../../components/header-room";
import type { IconName } from "../../components/icons";
import { SettingsAccentProvider, type SettingsWorkspace } from "../../components/settings-accent";
import { useWorkspaceAccess } from "../../navigation/access";
import { expoLocation } from "../../navigation/destinations";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { GoalsSettings } from "../goals/settings";
import { MemoryScreen } from "../knowledge/screen";
import {
  RitualHistoryScreen,
  RitualsSettingsScreen,
  RitualTemplateEditor,
} from "../rituals/settings";
import { isDesktopHost } from "../shell/desktop-host";
import { leavePage } from "../shell/leave-page";
import { WebPage } from "../shell/web-page";
import { ActivitySettingsScreen } from "./activity";
import { AgentReachScreen } from "./agent-reach";
import { AgentsDeskScreen } from "./agents-overview";
import { ConnectionsSettingsScreen } from "./connections";
import { SettingsHome } from "./home";
import {
  opensSettings,
  type SettingsDestinationId,
  searchSettings,
  settingsGroups,
} from "./navigation";
import { canManageNotifications } from "./notification-support";
import { ProfileSettingsScreen } from "./profile";
import { SecurityInvitationsScreen, SecuritySettingsScreen } from "./security";
import { SettingsRow } from "./settings-row";
import { SettingsScreen } from "./settings-screen";
import { SettingsSearch } from "./settings-search";
import { TextingSettingsScreen } from "./texting";
import {
  type ExpoSettingsTarget,
  expoSettingsAlias,
  expoSettingsTarget,
  settingsTargetOwner,
} from "./web-route";
import {
  CalendarSettingsScreen,
  FinanceSettingsScreen,
  MailRuleSettings,
  MailSettingsScreen,
  TaskSettingsScreen,
} from "./workspaces";

/** The browser's Settings list sits beside the page from the shell's wide breakpoint. */
const wideSettingsWidth = 768;

/** The browser address of each Settings row: canonical where one exists (NOH-158). */
const browserHrefs: Readonly<Partial<Record<SettingsDestinationId, string>>> = {
  profile: "/settings?page=profile",
  connections: "/settings?page=connections",
  security: "/settings?page=security",
  friends: "/settings/friends",
  activity: "/settings?page=activity",
  goals: "/settings?page=goals",
  rituals: "/settings?page=rituals",
  memory: "/settings?page=memory",
  tasks: "/settings?page=tasks",
  mail: "/settings?page=mail",
  calendar: "/settings?page=calendar",
  finances: "/settings?page=finances",
  agents: "/settings?page=connections&subpage=agent-settings",
  devices: "/settings/devices",
  "cloud-storage": "/settings/cloud-storage",
  texting: "/settings?page=texting",
  guide: "/settings/guide",
  tour: "/settings/workspace-tour",
};

/** The Mac app's own Settings pages, which the web host draws inside this frame. */
function desktopAppPages(): readonly { label: string; page: string; icon: IconName }[] {
  // A browser has only the download page; the others lead to it.
  return canManageNotifications()
    ? [
        { label: "Desktop App", page: "desktop", icon: "home" },
        { label: "Desktop Notifications", page: "notifications", icon: "notification" },
        { label: "Desktop Pet", page: "pet", icon: "star" },
        { label: "Wallpaper", page: "wallpaper", icon: "grid" },
      ]
    : [{ label: "Desktop App", page: "desktop", icon: "home" }];
}

const workspaceIds: readonly string[] = ["tasks", "mail", "calendar", "finances"];
const workspaceOf = (id: SettingsDestinationId | undefined): SettingsWorkspace | null =>
  id && workspaceIds.includes(id) ? (id as SettingsWorkspace) : null;

/** The searchable Settings list beside a browser Settings page. */
function SettingsList({ selected }: { selected?: SettingsDestinationId | undefined }) {
  const t = useTheme();
  const room = useHeaderRoom();
  const [query, setQuery] = useState("");
  const { page: openPage } = useLocalSearchParams<{ page?: string }>();
  const access = useWorkspaceAccess();
  const available = Object.keys(browserHrefs) as SettingsDestinationId[];
  const rows = searchSettings(
    query,
    available.filter((id) => opensSettings(access, id)),
  );
  const extra = desktopAppPages().filter(
    (page) =>
      access.opens(`/settings?page=${page.page}`) &&
      page.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const section = (title: string, children: ReactNode) => (
    <View key={title} style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ color: t.secondary, fontSize: 14, paddingHorizontal: 16 }}
      >
        {title}
      </Text>
      <View style={{ backgroundColor: t.surface, borderRadius: 16, overflow: "hidden" }}>
        {children}
      </View>
    </View>
  );
  return (
    <ScrollView
      role="navigation"
      aria-label="Settings"
      keyboardShouldPersistTaps="handled"
      style={{ width: 300, flexGrow: 0, ...room.up, ...room.clear }}
      contentContainerStyle={{ padding: 16, paddingTop: room.top + 16, gap: 20 }}
    >
      <SettingsSearch value={query} onChangeText={setQuery} />
      {settingsGroups.map((group) => {
        const groupRows = rows.filter((row) => row.group === group);
        if (group === "App") {
          if (!groupRows.length && !extra.length) return null;
          return section(group, [
            ...groupRows.map((row) => <ListRow key={row.id} row={row} selected={selected} />),
            ...extra.map((page) => (
              <CurrentRow key={page.page} current={page.page === openPage}>
                <SettingsRow
                  label={page.label}
                  icon={page.icon}
                  onPress={() =>
                    leavePage(() => router.push(`/settings?page=${page.page}` as Href))
                  }
                />
              </CurrentRow>
            )),
          ]);
        }
        return groupRows.length
          ? section(
              group,
              groupRows.map((row) => <ListRow key={row.id} row={row} selected={selected} />),
            )
          : null;
      })}
    </ScrollView>
  );
}

/** One row of the list, marked while its page is open. */
function CurrentRow({ current, children }: PropsWithChildren<{ current: boolean }>) {
  const t = useTheme();
  return (
    <View
      aria-current={current ? "page" : undefined}
      style={current ? { backgroundColor: t.line } : undefined}
    >
      {children}
    </View>
  );
}

function ListRow({
  row,
  selected,
}: {
  row: ReturnType<typeof searchSettings>[number];
  selected: SettingsDestinationId | undefined;
}) {
  const href = browserHrefs[row.id];
  return (
    <CurrentRow current={row.id === selected}>
      <SettingsRow
        label={row.label}
        icon={row.icon}
        workspace={workspaceOf(row.id) ?? undefined}
        selected={row.id === selected}
        onPress={() => href && leavePage(() => router.push(href as Href))}
      />
    </CurrentRow>
  );
}

/**
 * A browser Settings page: the Settings list beside the page when wide, or the page under a way
 * back to the list when narrow.
 */
export function SettingsWebFrame({
  selected,
  children,
}: PropsWithChildren<{ selected?: SettingsDestinationId | undefined }>) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { topic } = useLocalSearchParams<{ topic?: string }>();
  // A page of the guide leads back to its contents, so a second way back above it is one too many.
  const inGuide = selected === "guide" && !!topic;
  const content = (
    <SettingsAccentProvider workspace={workspaceOf(selected)}>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </SettingsAccentProvider>
  );
  if (width >= wideSettingsWidth)
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: t.canvas }}>
        <SettingsList selected={selected} />
        {content}
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      {inGuide ? null : (
        <View style={{ paddingHorizontal: 16 }}>
          <BackLink
            label="Settings"
            accessibilityLabel="Back to Settings"
            onPress={() => leavePage(() => router.push("/settings"))}
          />
        </View>
      )}
      <HeaderRoom value={0}>{content}</HeaderRoom>
    </View>
  );
}

function NotificationHelp() {
  const t = useTheme();
  return (
    <View style={{ padding: 20, gap: 12 }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
        Notifications
      </Text>
      <Text style={{ color: t.secondary, fontSize: 16 }}>
        Open Settings in the iPhone or Mac app to manage notifications on that device.
      </Text>
    </View>
  );
}
function TargetScreen({ target }: { target: ExpoSettingsTarget }) {
  const { state } = useAuth();
  switch (target.screen) {
    case "profile":
      return <ProfileSettingsScreen />;
    case "connections":
      return <ConnectionsSettingsScreen />;
    case "agent-settings":
      return <AgentsDeskScreen />;
    case "security":
      return <SecuritySettingsScreen />;
    case "workspace-access":
      return <AgentReachScreen />;
    case "invitations":
      // The web page sends an account that cannot invite back to Profile (inventory W-23).
      return state.user && state.user.canManageInvitations !== true ? (
        <Redirect href="/settings?page=profile" />
      ) : (
        <SecurityInvitationsScreen />
      );
    case "activity":
      return <ActivitySettingsScreen />;
    case "goals":
      return <GoalsSettings />;
    case "completed-outcomes":
      return <GoalsSettings initialTab="completed" />;
    case "memory":
      return <MemoryScreen />;
    case "rituals":
      return <RitualsSettingsScreen />;
    case "ritual-editor":
      return <RitualTemplateEditor kind={target.kind} />;
    case "ritual-history":
      return <RitualHistoryScreen />;
    case "calendar":
      return <CalendarSettingsScreen />;
    case "tasks":
      return <TaskSettingsScreen />;
    case "mail":
      return <MailSettingsScreen />;
    case "mail-rule":
      return <MailRuleSettings id={target.id} />;
    case "finances":
      return <FinanceSettingsScreen />;
    case "texting":
      return <TextingSettingsScreen />;
    case "notification-help":
      return <NotificationHelp />;
    case "desktop-app":
      return state.user ? <WebPage user={state.user} /> : null;
    case "redirect":
      return <Redirect href={target.href as Href} />;
  }
}

/**
 * `/settings` in the browser (NOH-158): the canonical `?page[&subpage][&review]` address renders
 * its iPhone Settings screen. Bare `/settings`, reached inside Expo, is the Settings list when
 * narrow and Profile beside the list when wide, as the web page opens on Profile.
 */
export function SettingsWebPage() {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const { width } = useWindowDimensions();
  const search = new URL(expoLocation("/settings", params), "https://nohmi.invalid").search;
  const target = expoSettingsTarget(search, isDesktopHost());
  if (!search && width < wideSettingsWidth) return <SettingsHome />;
  if (!target) return <SettingsHome />;
  // Agents is a page of its own, as wide as the window, with no Settings list beside it.
  if (target.screen === "agent-settings" || target.screen === "workspace-access")
    return <TargetScreen key={search} target={target} />;
  return (
    <SettingsWebFrame selected={settingsTargetOwner(target)}>
      {/* A new page starts fresh; the list beside it keeps its search. */}
      <TargetScreen key={search} target={target} />
    </SettingsWebFrame>
  );
}

/**
 * An Expo Settings screen address in the browser: one with a canonical form is replaced by it,
 * so the address bar, reload and back always show `/settings?page=…`; the others render inside
 * the browser Settings frame.
 */
export function SettingsWebAddress({
  selected,
  routeParams = [],
  children,
}: PropsWithChildren<{
  selected?: SettingsDestinationId | undefined;
  /** Dynamic segment names, which Expo Router reports beside the query. */
  routeParams?: readonly string[];
}>) {
  const path = usePathname();
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const query = Object.fromEntries(
    Object.entries(params).filter(([key]) => !routeParams.includes(key)),
  );
  const search = new URL(expoLocation(path, query), "https://nohmi.invalid").search;
  const alias = expoSettingsAlias(path.replace(/\/+$/, ""), search);
  if (alias) return <Redirect href={alias as Href} />;
  return <SettingsWebFrame selected={selected}>{children}</SettingsWebFrame>;
}

/** `/settings/[section]` in the browser. */
export function SettingsWebSection() {
  const { section } = useLocalSearchParams<{ section: string }>();
  // These are as wide as the window, like Agents.
  if (section === "devices" || section === "cloud-storage") return <SettingsScreen />;
  return (
    <SettingsWebAddress selected={section as SettingsDestinationId} routeParams={["section"]}>
      <SettingsScreen />
    </SettingsWebAddress>
  );
}
