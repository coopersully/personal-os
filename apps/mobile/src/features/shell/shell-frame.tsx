import { type Href, router, usePathname, useUnstableGlobalHref } from "expo-router";
import { type PropsWithChildren, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useAccountMenu } from "../../components/account-menu";
import { actionToast } from "../../components/action-toast";
import { Dropdown } from "../../components/dropdown";
import { HeaderBackdrop } from "../../components/header-backdrop";
import { HeaderRoom } from "../../components/header-room";
import { Icon, type IconName } from "../../components/icons";
import { SettingsAccentContext } from "../../components/settings-accent";
import { ShellSidebarOpen, ShellTitle } from "../../components/shell-title";
import {
  dockOverlap,
  hasWorkspaceDock,
  WorkspaceClearance,
} from "../../components/workspace-clearance";
import { WorkspaceDock } from "../../components/workspace-dock";
import { WorkspaceHeader } from "../../components/workspace-header";
import { useWorkspaceAccess } from "../../navigation/access";
import { workspaceOrder } from "../../navigation/workspace-order";
import {
  type WorkspaceWithPages,
  workspaceHome,
  workspacePages,
} from "../../navigation/workspace-pages";
import { radius, useTheme, workspaceColor, workspaces } from "../../theme";
import { type DesktopAction, receiveDesktopActions } from "./desktop-host";
import { leavePage } from "./leave-page";
import {
  type MacWindowControls,
  macDestinations,
  macGlassBridge,
  runMacCompose,
  useMacComposeAvailable,
  useMacWindowCommands,
  useMacWindowControls,
} from "./mac-window";
import { ManagerPane, ManagerPaneToggle, managerPaneApplies, useManagerPane } from "./manager-pane";
import { shellNavigate } from "./navigate";
import { shellPageTitle } from "./page-title";
import { usePersistedFlag } from "./persisted-flag";
import { ShellSidebar, sidebarWidth } from "./sidebar";

/** The web shell's desktop breakpoint: the rail and page sidebar replace the phone dock. */
export const wideShellWidth = 768;
/** Wide enough to dock the manager conversation beside the page, as the web shell does. */
export const dockedManagerWidth = 1024;
/** The detailed Finance tables need this much before the conversation fits beside them. */
export const detailedDockWidth = 1536;

/** The workspace a location belongs to: `index` (Today), a workspace id, or null. */
export function shellOwner(path: string): string | null {
  if (path === "/today" || path === "/") return "index";
  if (path.startsWith("/finance-")) return "finances";
  if (path.startsWith("/calendar-event")) return "calendar";
  if (path.startsWith("/task-")) return "tasks";
  const first = path.split("/")[1] ?? "";
  return (workspaceOrder as readonly string[]).includes(first) ? first : null;
}

const accents = ["tasks", "mail", "calendar", "finances", "notes"] as const;
const accentOf = (owner: string | null) => accents.find((id) => id === owner);

const workspaceHref = (id: string) => (id === "index" ? "/today" : workspaceHome(id));
/** The Go menu's Command-1 to Command-5 order. */
const railOrder = ["index", "calendar", "tasks", "mail", "finances", "notes"];
const railWorkspaces = railOrder.flatMap((id) => workspaces.filter((w) => w.id === id));

function RailLink({
  label,
  icon,
  href,
  active,
  tint,
}: {
  label: string;
  icon: IconName;
  href: string;
  active: boolean;
  tint: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      aria-current={active ? "page" : undefined}
      onPress={() => leavePage(() => shellNavigate(href))}
      style={({ pressed }) => [
        styles.railLink,
        (active || pressed) && { backgroundColor: t.pressed },
      ]}
    >
      <Icon name={icon} size={22} filled={active} color={active ? tint : t.secondary} />
    </Pressable>
  );
}

/** The account button at the foot of the rail, with its menu opening beside it. */
function RailAccount() {
  const t = useTheme();
  return (
    <Dropdown label="Account menu" groups={useAccountMenu()} style={styles.railLink}>
      <View style={[styles.avatar, { backgroundColor: t.surface }]}>
        <Icon name="profile" color={t.secondary} size={17} />
      </View>
    </Dropdown>
  );
}

/** The workspace rail: every workspace, then Messages, Settings and the account. */
export function ShellRail() {
  const t = useTheme();
  const path = usePathname();
  const owner = shellOwner(path);
  const access = useWorkspaceAccess();
  return (
    <ScrollView
      role="navigation"
      aria-label="Workspace navigation"
      style={styles.rail}
      contentContainerStyle={styles.railItems}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.railGroup}>
        {railWorkspaces
          .filter(({ id }) => access.includes(id))
          .map((workspace) => (
            <RailLink
              key={workspace.id}
              label={workspace.label}
              icon={workspace.icon}
              href={workspaceHref(workspace.id)}
              active={owner === workspace.id}
              tint={workspaceColor(t, workspace.id)}
            />
          ))}
      </View>
      <View style={styles.railGroup}>
        {access.full ? (
          <RailLink
            label="Messages"
            icon="comment"
            href="/messages"
            active={path === "/messages" || path.endsWith("/messages")}
            tint={t.ink}
          />
        ) : null}
        <RailLink
          label="Settings"
          icon="settings"
          href="/settings"
          active={path === "/settings" || path.startsWith("/settings/")}
          tint={t.ink}
        />
        <RailAccount />
      </View>
    </ScrollView>
  );
}

/**
 * The signed-in browser frame. Wide: rail, the workspace's page sidebar, a content column under
 * the app bar and, wide enough, the docked manager conversation. Narrow: the iPhone layout, with
 * the app bar on top and the page dock below. The app bar holds the page title and a few buttons:
 * search opens in place on request, never as a standing field.
 */
/** The Vite shell's preference keys, so both renderers keep one layout across the cutover. */
export const railCollapsedKey = "nohmi.workspace-rail-collapsed.v1";
export const sidebarCollapsedKey = "nohmi.expo-sidebar-collapsed.v1";

/**
 * File menu editors. A new record's editor opens directly, as the in-app add buttons open it,
 * because the link dispatch only admits editor addresses for existing records.
 */
export const macCaptureRoutes: Record<string, Href> = {
  task: { pathname: "/task-editor", params: { kind: "task" } },
  reminder: { pathname: "/task-editor", params: { kind: "reminder" } },
  event: { pathname: "/calendar-event-edit" },
};

/** Focuses and selects an open search field; Settings keeps its own on the page. */
function focusSearch() {
  const field =
    document.getElementById("nohmi-search") ?? document.getElementById("nohmi-settings-search");
  if (!(field instanceof HTMLInputElement)) return false;
  field.focus();
  field.select();
  return true;
}

/** Runs the Mac app's queued quick actions while the frame is shown. */
function useDesktopActions(capture: boolean) {
  const captures = useRef(capture);
  captures.current = capture;
  const run = useRef((action: DesktopAction) => {
    if (action.action === "capture" && !captures.current)
      actionToast("Quick action").error("This account opens Finances only.");
    else if (action.action === "open") leavePage(() => shellNavigate(action.path));
    else if (action.action === "capture")
      leavePage(() => router.push(macCaptureRoutes[action.kind] as Href));
    else actionToast("Quick action").error("The desktop action failed. Try again from nohmi.");
  });
  useEffect(
    () =>
      receiveDesktopActions({
        run: (action) => run.current(action),
        failed: () =>
          actionToast("Quick action").error(
            "Desktop quick actions couldn’t connect. Reopen nohmi to retry.",
          ),
      }),
    [],
  );
}

export function ShellFrame({
  detailed = false,
  children,
}: PropsWithChildren<{ detailed?: boolean }>) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const path = usePathname();
  const wide = width >= wideShellWidth;
  const docked = width >= (detailed ? detailedDockWidth : dockedManagerWidth);
  const owner = shellOwner(path);
  const showDock = !wide && hasWorkspaceDock(path);
  const access = useWorkspaceAccess();
  // Calendar's chat is beside its page here, so it has no list of pages.
  const paged =
    owner !== null && owner !== "calendar" && owner in workspacePages
      ? (owner as WorkspaceWithPages)
      : null;
  // Only the Mac title bar can reopen a collapsed pane, so browsers always show both.
  const mac = macGlassBridge() !== undefined;
  const [railCollapsed, toggleRail] = usePersistedFlag(railCollapsedKey);
  const [sidebarCollapsed, toggleSidebar] = usePersistedFlag(sidebarCollapsedKey);
  const pane = useManagerPane();
  const compose = useMacComposeAvailable();
  const [searching, setSearching] = useState(false);
  const chat = docked && !!pane && managerPaneApplies(path);
  const controls: MacWindowControls = {
    ready: true,
    rail: wide,
    railOpen: wide && !(mac && railCollapsed),
    sidebar: wide && !!paged,
    sidebarOpen: wide && !!paged && !(mac && sidebarCollapsed),
    chat,
    chatOpen: chat && !pane?.hidden,
    automations: false,
    find: true,
    compose,
  };
  const titleBar = useMacWindowControls(controls);
  const params = new URLSearchParams(useUnstableGlobalHref().split("?")[1]);
  const title = shellPageTitle(path, mac, params);
  useDesktopActions(access.full);
  useMacWindowCommands((command) => {
    if (command === "rail" && controls.rail) toggleRail();
    else if (command === "sidebar" && controls.sidebar) toggleSidebar();
    else if (command === "chat" && controls.chat) pane?.toggle();
    else if (command === "find") {
      if (!focusSearch()) setSearching(true);
    } else if (command === "compose") return runMacCompose();
    else if (Object.hasOwn(macCaptureRoutes, command)) {
      if (!access.full) return false;
      leavePage(() => router.push(macCaptureRoutes[command] as Href));
    } else if (Object.hasOwn(macDestinations, command)) {
      const destination = macDestinations[command as keyof typeof macDestinations];
      if (!access.opens(destination)) return false;
      leavePage(() => shellNavigate(destination));
    } else return false;
    return true;
  });
  return (
    // The frame fills the window, so pages scroll inside the content column, not the document.
    <View style={[styles.frame, { height, backgroundColor: t.canvas }]}>
      {controls.railOpen ? <ShellRail /> : null}
      {controls.sidebarOpen && paged ? <ShellSidebar owner={paged} /> : null}
      <View style={styles.column}>
        <View role="banner" style={styles.appBar}>
          <HeaderBackdrop height={appBarHeight} />
          {/* An open search needs the whole row of a phone. */}
          {title && (wide || !searching) ? (
            <Text
              accessibilityRole="header"
              aria-level={1}
              numberOfLines={1}
              style={[styles.pageTitle, { color: t.ink }]}
            >
              {title}
            </Text>
          ) : null}
          <View style={styles.header}>
            <WorkspaceHeader
              compact={{
                searching,
                onSearching: setSearching,
                searchButton: !titleBar,
                switcher: !wide,
                account: !controls.railOpen,
              }}
            />
          </View>
          {/* AppKit's title bar button replaces the page's own chat toggle. */}
          {titleBar && chat ? null : <ManagerPaneToggle docked={docked} />}
        </View>
        <View role="main" style={styles.content}>
          {/* The row is in flow on web. Only the fade extends into the page. */}
          <WorkspaceClearance.Provider value={showDock ? dockOverlap(path) : 0}>
            {/* A page that scrolls passes behind the app bar. */}
            <HeaderRoom value={appBarHeight}>
              <ShellTitle.Provider value={!!title}>
                <ShellSidebarOpen.Provider value={controls.sidebarOpen}>
                  {/* Buttons and switches take the open workspace's color. */}
                  <SettingsAccentContext.Provider value={accentOf(owner)}>
                    {children}
                  </SettingsAccentContext.Provider>
                </ShellSidebarOpen.Provider>
              </ShellTitle.Provider>
            </HeaderRoom>
          </WorkspaceClearance.Provider>
        </View>
        {showDock ? (
          <View role="navigation" aria-label="Page navigation">
            <WorkspaceDock />
          </View>
        ) : null}
      </View>
      {docked ? (
        <ManagerPane
          leading={
            (controls.railOpen ? styles.rail.width : 0) +
            (controls.sidebarOpen && paged ? sidebarWidth : 0)
          }
        />
      ) : null}
    </View>
  );
}

const appBarHeight = 56;
const styles = StyleSheet.create({
  frame: { flexDirection: "row", flexShrink: 0 },
  rail: {
    width: 64,
    flexGrow: 0,
    flexShrink: 0,
    minHeight: 0,
    zIndex: 30,
  },
  railItems: {
    flexGrow: 1,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "space-between",
  },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  railGroup: { gap: 6, alignItems: "center" },
  railLink: {
    width: 44,
    height: 44,
    borderRadius: radius.menu,
    alignItems: "center",
    justifyContent: "center",
  },
  column: { flex: 1, minWidth: 0, minHeight: 0 },
  appBar: {
    zIndex: 20,
    height: appBarHeight,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 12,
  },
  header: { flex: 1, minWidth: 0 },
  pageTitle: { flexShrink: 1, maxWidth: 320, paddingLeft: 20, fontSize: 20, fontWeight: "700" },
  content: { flex: 1, minHeight: 0 },
});
