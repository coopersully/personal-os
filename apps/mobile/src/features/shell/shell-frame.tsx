import { type Href, router, usePathname } from "expo-router";
import { type PropsWithChildren, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon, type IconName } from "../../components/icons";
import {
  dockOverlap,
  hasWorkspaceDock,
  WorkspaceClearance,
} from "../../components/workspace-clearance";
import { WorkspaceDock } from "../../components/workspace-dock";
import { WorkspaceHeader } from "../../components/workspace-header";
import {
  regionMotion,
  useWorkspaceMotion,
  workspaceOrder,
} from "../../navigation/workspace-motion";
import {
  selectedPage,
  type WorkspaceWithPages,
  workspacePages,
} from "../../navigation/workspace-pages";
import { radius, useTheme, workspaceColor, workspaces } from "../../theme";
import { useAssistantBadge } from "../finances/conversation-unread";
import { leaveConversation } from "../mail/composer-guard";
import { useMailUpkeep } from "../mail/data";
import { type DesktopAction, receiveDesktopActions } from "./desktop-host";
import { leaveEditor } from "./leave-guard";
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

/** The web shell's desktop breakpoint: the rail and page sidebar replace the phone dock. */
export const wideShellWidth = 768;
/** Wide enough to dock the manager conversation beside the page, as the web shell does. */
export const dockedManagerWidth = 1024;

/** The workspace a location belongs to: `index` (Today), a workspace id, or null. */
export function shellOwner(path: string): string | null {
  if (path === "/today" || path === "/") return "index";
  if (path.startsWith("/finance-")) return "finances";
  const first = path.split("/")[1] ?? "";
  return (workspaceOrder as readonly string[]).includes(first) ? first : null;
}

const workspaceHref = (id: string) => (id === "index" ? "/today" : `/${id}`);
const pageHref = (owner: string, page: string) =>
  page === "index" ? `/${owner}` : `/${owner}/${page}`;
const railWorkspaces = workspaceOrder.flatMap((id) => workspaces.filter((w) => w.id === id));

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
      onPress={() => shellNavigate(href)}
      style={({ pressed }) => [
        styles.railLink,
        (active || pressed) && { backgroundColor: t.pressed },
      ]}
    >
      <Icon name={icon} size={22} filled={active} color={active ? tint : t.secondary} />
    </Pressable>
  );
}

/** The workspace rail: every workspace in iPhone order, then Messages and Settings. */
export function ShellRail() {
  const t = useTheme();
  const path = usePathname();
  const owner = shellOwner(path);
  return (
    <View
      role="navigation"
      aria-label="Workspace navigation"
      style={[styles.rail, { borderRightColor: t.line }]}
    >
      <View style={styles.railGroup}>
        {railWorkspaces.map((workspace) => (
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
        <RailLink
          label="Messages"
          icon="reply"
          href="/messages"
          active={path === "/messages" || path.endsWith("/messages")}
          tint={t.ink}
        />
        <RailLink
          label="Settings"
          icon="settings"
          href="/settings"
          active={path === "/settings" || path.startsWith("/settings/")}
          tint={t.ink}
        />
      </View>
    </View>
  );
}

function SidebarPage({
  owner,
  page,
  selected,
  badge,
}: {
  owner: WorkspaceWithPages;
  page: (typeof workspacePages)[WorkspaceWithPages][number];
  selected: boolean;
  badge?: { value: string; label: string } | undefined;
}) {
  const t = useTheme();
  const tint = workspaceColor(t, owner);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={badge ? `${page.label}, ${badge.label}` : page.label}
      aria-current={selected ? "page" : undefined}
      onPress={() => shellNavigate(pageHref(owner, page.name))}
      style={({ pressed }) => [
        styles.page,
        (selected || pressed) && { backgroundColor: t.pressed },
      ]}
    >
      <Icon name={page.icon} size={19} filled={selected} color={selected ? tint : t.secondary} />
      <Text numberOfLines={1} style={[styles.pageLabel, { color: selected ? t.ink : t.secondary }]}>
        {page.label}
      </Text>
      {badge ? (
        <Text style={[styles.count, { color: t.white, backgroundColor: tint }]}>{badge.value}</Text>
      ) : null}
    </Pressable>
  );
}

function FinanceSidebarPages({ selected }: { selected: string }) {
  const assistant = useAssistantBadge();
  return workspacePages.finances.map((page) => (
    <SidebarPage
      key={page.name}
      owner="finances"
      page={page}
      selected={selected === page.name}
      badge={page.name === "assistant" ? assistant : undefined}
    />
  ));
}

function MailSidebarPages({ selected }: { selected: string }) {
  const hosts = useMailUpkeep();
  // As on iPhone, Decisions appears once a mail steward is active.
  const decisions = hosts.data?.schedules.some((schedule) => schedule.state === "active");
  return workspacePages.mail
    .filter((page) => decisions || page.name !== "review")
    .map((page) => (
      <SidebarPage key={page.name} owner="mail" page={page} selected={selected === page.name} />
    ));
}

/** The per-workspace sidebar: the same pages as the iPhone dock, with their counts. */
export function ShellSidebar({ owner }: { owner: WorkspaceWithPages }) {
  const t = useTheme();
  const path = usePathname();
  const motion = useWorkspaceMotion();
  const selected = selectedPage(path);
  const label = workspaces.find((workspace) => workspace.id === owner)?.label ?? owner;
  return (
    <View
      role="navigation"
      aria-label={`${label} pages`}
      style={[styles.sidebar, { borderRightColor: t.line }]}
    >
      <ScrollView contentContainerStyle={styles.sidebarContent}>
        <Text accessibilityRole="header" style={[styles.sidebarTitle, { color: t.ink }]}>
          {label}
        </Text>
        <View style={motion ? regionMotion(motion.workspaceProgress, 12) : undefined}>
          {owner === "finances" ? (
            <FinanceSidebarPages selected={selected} />
          ) : owner === "mail" ? (
            <MailSidebarPages selected={selected} />
          ) : (
            workspacePages[owner].map((page) => (
              <SidebarPage
                key={page.name}
                owner={owner}
                page={page}
                selected={selected === page.name}
              />
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * The signed-in browser frame. Wide: rail, the workspace's page sidebar, a content column under
 * the app bar and, wide enough, the docked manager conversation. Narrow: the iPhone layout, with
 * the app bar on top and the page dock below. The app bar is the iPhone workspace header, which
 * owns workspace switching and search, plus the agent chat control.
 */
/** The Vite shell's preference keys, so both renderers keep one layout across the cutover. */
export const railCollapsedKey = "nohmi.workspace-rail-collapsed.v1";
export const sidebarCollapsedKey = "nohmi.expo-sidebar-collapsed.v1";

function readFlag(key: string) {
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function usePersistedFlag(key: string) {
  const [value, setValue] = useState(() => readFlag(key));
  const toggle = () =>
    setValue((current) => {
      try {
        window.localStorage.setItem(key, String(!current));
      } catch {
        // A restricted browser keeps the in-memory state.
      }
      return !current;
    });
  return [value, toggle] as const;
}

/**
 * File menu editors. A new record's editor opens directly, as the in-app add buttons open it,
 * because the link dispatch only admits editor addresses for existing records.
 */
export const macCaptureRoutes: Record<string, Href> = {
  task: { pathname: "/task-editor", params: { kind: "task" } },
  reminder: { pathname: "/task-editor", params: { kind: "reminder" } },
  event: { pathname: "/calendar-event-edit" },
};

/** Focuses and selects the app bar's search field, as Command-F does in the Vite renderer. */
function focusSearch() {
  const field = document.getElementById("nohmi-search");
  if (!(field instanceof HTMLInputElement)) return false;
  field.focus();
  field.select();
  return true;
}

/** Runs the Mac app's queued quick actions while the frame is shown. */
function useDesktopActions() {
  const run = useRef((action: DesktopAction) => {
    if (action.action === "open") leaveEditor(() => shellNavigate(action.path));
    else if (action.action === "capture")
      leaveEditor(() => router.push(macCaptureRoutes[action.kind] as Href));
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

/** A window command leaves the open editor and any reply written in an open Mail conversation. */
const leave = (proceed: () => void) => leaveEditor(() => leaveConversation(proceed));

export function ShellFrame({ children }: PropsWithChildren) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const path = usePathname();
  const wide = width >= wideShellWidth;
  const docked = width >= dockedManagerWidth;
  const owner = shellOwner(path);
  const showDock = !wide && hasWorkspaceDock(path);
  const paged = owner !== null && owner in workspacePages ? (owner as WorkspaceWithPages) : null;
  // Only the Mac title bar can reopen a collapsed pane, so browsers always show both.
  const mac = macGlassBridge() !== undefined;
  const [railCollapsed, toggleRail] = usePersistedFlag(railCollapsedKey);
  const [sidebarCollapsed, toggleSidebar] = usePersistedFlag(sidebarCollapsedKey);
  const pane = useManagerPane();
  const compose = useMacComposeAvailable();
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
  const title = shellPageTitle(path, mac);
  useDesktopActions();
  useMacWindowCommands((command) => {
    if (command === "rail" && controls.rail) toggleRail();
    else if (command === "sidebar" && controls.sidebar) toggleSidebar();
    else if (command === "chat" && controls.chat) pane?.toggle();
    else if (command === "find") return focusSearch();
    else if (command === "compose") return runMacCompose();
    else if (Object.hasOwn(macCaptureRoutes, command))
      leave(() => router.push(macCaptureRoutes[command] as Href));
    else if (Object.hasOwn(macDestinations, command))
      leave(() => shellNavigate(macDestinations[command as keyof typeof macDestinations]));
    else return false;
    return true;
  });
  return (
    // The frame fills the window, so pages scroll inside the content column, not the document.
    <View style={[styles.frame, { height, backgroundColor: t.canvas }]}>
      {controls.railOpen ? <ShellRail /> : null}
      {controls.sidebarOpen && paged ? <ShellSidebar owner={paged} /> : null}
      <View style={styles.column}>
        <View role="banner" style={styles.appBar}>
          {wide && title ? (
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
            <WorkspaceHeader />
          </View>
          {/* AppKit's title bar button replaces the page's own chat toggle. */}
          {titleBar && chat ? null : <ManagerPaneToggle docked={docked} />}
        </View>
        <View role="main" style={styles.content}>
          {/* The row is in flow on web. Only the fade extends into the page. */}
          <WorkspaceClearance.Provider value={showDock ? dockOverlap(path) : 0}>
            {children}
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
            (controls.sidebarOpen && paged ? styles.sidebar.width : 0)
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flexDirection: "row", flexShrink: 0 },
  rail: {
    width: 64,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "space-between",
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  railGroup: { gap: 6, alignItems: "center" },
  railLink: {
    width: 44,
    height: 44,
    borderRadius: radius.menu,
    alignItems: "center",
    justifyContent: "center",
  },
  sidebar: { width: 232, borderRightWidth: StyleSheet.hairlineWidth },
  sidebarContent: { padding: 12, gap: 4 },
  sidebarTitle: { fontSize: 22, fontWeight: "700", paddingHorizontal: 10, paddingVertical: 12 },
  page: {
    minHeight: 40,
    borderRadius: radius.menu,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  pageLabel: { flex: 1, fontSize: 15, fontWeight: "500" },
  count: {
    minWidth: 22,
    paddingHorizontal: 6,
    // Clamped to half the 22-point badge, so it stays a capsule.
    borderRadius: radius.menu,
    overflow: "hidden",
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 22,
  },
  column: { flex: 1, minWidth: 0, minHeight: 0 },
  appBar: { zIndex: 20, flexDirection: "row", alignItems: "center", paddingRight: 12 },
  header: { flex: 1, minWidth: 0 },
  pageTitle: { flexShrink: 0, maxWidth: 320, paddingLeft: 20, fontSize: 20, fontWeight: "700" },
  content: { flex: 1, minHeight: 0 },
});
