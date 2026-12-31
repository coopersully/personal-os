import {
  type NoteSummary,
  type TaskList,
  type TaskProject,
  taskDirectoryRecordPath,
} from "@personal-os/domain";
import { useUnstableGlobalHref } from "expo-router";
import type { PropsWithChildren } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon, type IconName } from "../../components/icons";
import type { WorkspaceWithPages } from "../../navigation/workspace-pages";
import { radius, tabular, useTheme, withAlpha, workspaceColor, workspaces } from "../../theme";
import { useMailDecisionCount } from "../decisions/mail-asking";
import { useAssistantBadge } from "../finances/conversation-unread";
import { useMailAccounts } from "../mail/data";
import { noteTitle, useNotes } from "../notes/queries";
import { containerDirectory, projectDisplayNames } from "../tasks/container-directory";
import { useTaskResources } from "../tasks/data";
import { browseScopes, useItemCounts } from "../tasks/navigation-counts";
import { leavePage } from "./leave-page";
import { shellNavigate } from "./navigate";
import { usePersistedFlag } from "./persisted-flag";

/** The address keys that choose a sidebar destination; filters and open records do not. */
const scopeKeys = ["view", "unread", "archive", "list", "project"] as const;
/** The page a section opens without a written view. */
const defaultViews: Record<string, string> = {
  "/finances/plan": "Budget",
  "/finances/assistant": "For you",
  "/mail": "all",
};

function scopeOf(href: string) {
  const url = new URL(href || "/", "https://nohmi.invalid");
  const scope = scopeKeys.map((key) => {
    const value = url.searchParams.get(key) ?? "";
    return key === "view" && value === defaultViews[url.pathname] ? "" : value;
  });
  // An open note is a destination of its own.
  const note = url.pathname === "/notes/page" ? url.searchParams.get("id") : null;
  return JSON.stringify([url.pathname, ...scope, note]);
}

/** Whether `href` is the destination on screen, whatever filters or record are open in it. */
export const sidebarSelected = (href: string, location: string) =>
  scopeOf(href) === scopeOf(location);

type Destination = {
  label: string;
  icon: IconName;
  href: string;
  count?: number | undefined;
  /** Replaces the count, for a badge with its own words. */
  badge?: { value: string; label: string } | undefined;
};

function useDestination(owner: WorkspaceWithPages, { label, href, count, badge }: Destination) {
  const t = useTheme();
  const location = useUnstableGlobalHref();
  const selected = sidebarSelected(href, location);
  const value = badge?.value ?? count?.toLocaleString("en-US");
  const spoken = badge?.label ?? value;
  return {
    t,
    tint: workspaceColor(t, owner),
    selected,
    value,
    link: {
      accessibilityRole: "link" as const,
      accessibilityLabel: spoken ? `${label}, ${spoken}` : label,
      "aria-current": selected ? ("page" as const) : undefined,
      onPress: () => leavePage(() => shellNavigate(href)),
    },
  };
}

/** A workspace's main destination, filled with its color while it is open. */
function SidebarCard({
  owner,
  wide = false,
  ...item
}: Destination & { owner: WorkspaceWithPages; wide?: boolean }) {
  const { t, tint, selected, value, link } = useDestination(owner, item);
  const ink = selected ? t.canvas : t.ink;
  const icon = <Icon name={item.icon} size={20} filled={selected} color={selected ? ink : tint} />;
  const count = value ? (
    <Text style={[styles.cardCount, tabular, { color: ink }]}>{value}</Text>
  ) : null;
  const label = (
    <Text numberOfLines={1} style={[wide ? styles.cardTitle : styles.cardLabel, { color: ink }]}>
      {item.label}
    </Text>
  );
  return (
    <Pressable
      {...link}
      style={({ pressed }) => [
        styles.card,
        wide ? styles.wideCard : styles.halfCard,
        { backgroundColor: selected ? tint : withAlpha(tint, pressed ? 0.24 : 0.14) },
      ]}
    >
      {wide ? (
        <>
          {icon}
          {label}
          {count}
        </>
      ) : (
        <>
          <View style={styles.cardTop}>
            {icon}
            {count}
          </View>
          {label}
        </>
      )}
    </Pressable>
  );
}

function SidebarRow({ owner, ...item }: Destination & { owner: WorkspaceWithPages }) {
  const { t, tint, selected, value, link } = useDestination(owner, item);
  return (
    <Pressable
      {...link}
      style={({ pressed }) => [
        styles.row,
        (selected || pressed) && { backgroundColor: withAlpha(tint, 0.16) },
      ]}
    >
      <Icon name={item.icon} size={17} filled={selected} color={selected ? tint : t.secondary} />
      <Text numberOfLines={1} style={[styles.rowLabel, { color: selected ? t.ink : t.secondary }]}>
        {item.label}
      </Text>
      {item.badge ? (
        <Text style={[styles.badge, { color: t.canvas, backgroundColor: tint }]}>{value}</Text>
      ) : value ? (
        <Text style={[styles.rowCount, tabular, { color: t.secondary }]}>{value}</Text>
      ) : null}
    </Pressable>
  );
}

/** A titled group. With an `id` it folds away, and stays folded on this device. */
function SidebarGroup({ title, id, children }: PropsWithChildren<{ title: string; id?: string }>) {
  const t = useTheme();
  const [folded, toggle] = usePersistedFlag(`nohmi.sidebar-${id ?? "group"}-folded.v1`);
  const hidden = !!id && folded;
  const heading = <Text style={[styles.groupTitle, { color: t.secondary }]}>{title}</Text>;
  return (
    <View role="group" aria-label={title} style={styles.group}>
      {id ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded: !hidden }}
          aria-expanded={!hidden}
          onPress={toggle}
          style={styles.groupHeader}
        >
          {heading}
          <Chevron direction={hidden ? "right" : "down"} size="text" />
        </Pressable>
      ) : (
        <View style={styles.groupHeader}>{heading}</View>
      )}
      {hidden ? null : children}
    </View>
  );
}

const taskScopes = [
  { view: "today" },
  browseScopes.all,
  browseScopes.upcoming,
  browseScopes.history,
  browseScopes.trash,
] as const;

/** How many records a collection lists before its "All" page takes over. */
const collectionLimit = 12;

function TasksSidebar() {
  const resources = useTaskResources();
  const [today, all, upcoming, history, trash] = useItemCounts([...taskScopes]);
  const lists = resources.lists.data ?? [];
  const projects = resources.projects.data ?? [];
  const projectNames = projectDisplayNames(lists, projects);
  const sort = resources.settings.data?.preferences.taskContainerSort;
  const open = (mode: "lists" | "projects") =>
    containerDirectory({ mode, status: "active", search: "", sort, lists, projects })
      .slice(0, collectionLimit)
      .map(({ record }) => record);
  const hrefOf = (record: TaskList | TaskProject) =>
    taskDirectoryRecordPath(
      record,
      "listId" in record ? lists.find((list) => list.id === record.listId) : record,
    );
  const archived =
    resources.lists.data && resources.projects.data
      ? containerDirectory({ mode: "archive", search: "", lists, projects }).length
      : undefined;
  return (
    <>
      <SidebarCard
        wide
        owner="tasks"
        label="Today"
        icon="calendar"
        href="/tasks?view=today"
        count={today}
      />
      <View style={styles.cards}>
        <SidebarCard owner="tasks" label="All" icon="tasks" href="/tasks?view=all" count={all} />
        <SidebarCard
          owner="tasks"
          label="Upcoming"
          icon="clock"
          href="/tasks?view=upcoming"
          count={upcoming}
        />
      </View>
      <SidebarGroup title="Direction">
        <SidebarRow owner="tasks" label="Goals" icon="target" href="/tasks/goals" />
        <SidebarRow owner="tasks" label="Habits" icon="refresh" href="/tasks/habits" />
      </SidebarGroup>
      <SidebarGroup title="Projects" id="projects">
        <SidebarRow owner="tasks" label="All projects" icon="project" href="/tasks/projects" />
        {open("projects").map((record) => (
          <SidebarRow
            key={record.id}
            owner="tasks"
            label={projectNames.get(record.id) ?? record.name}
            icon="project"
            href={hrefOf(record)}
          />
        ))}
      </SidebarGroup>
      <SidebarGroup title="Lists" id="lists">
        <SidebarRow owner="tasks" label="All lists" icon="views" href="/tasks/lists" />
        {open("lists").map((record) => (
          <SidebarRow
            key={record.id}
            owner="tasks"
            label={record.name}
            icon={"kind" in record && record.kind === "inbox" ? "inbox" : "views"}
            href={hrefOf(record)}
          />
        ))}
      </SidebarGroup>
      <SidebarGroup title="Agent">
        <SidebarRow owner="tasks" label="Chat" icon="comment" href="/tasks/chat" />
      </SidebarGroup>
      <SidebarGroup title="More">
        <SidebarRow owner="tasks" label="Browse" icon="grid" href="/tasks/views" />
        <SidebarRow
          owner="tasks"
          label="History"
          icon="history"
          href="/tasks?view=history"
          count={history}
        />
        <SidebarRow
          owner="tasks"
          label="Trash"
          icon="trash"
          href="/tasks?view=trash"
          count={trash}
        />
        <SidebarRow
          owner="tasks"
          label="Archive"
          icon="archive"
          href="/tasks?archive=all"
          count={archived}
        />
      </SidebarGroup>
    </>
  );
}

function MailSidebar() {
  const { agent, count } = useMailDecisionCount();
  const accounts = useMailAccounts();
  // As on iPhone, Decisions appears with a mail steward or a new sender who waits.
  const decisions = agent.active || count > 0;
  const unread = accounts.data
    ?.flatMap((account) => account.mailboxes)
    .filter((mailbox) => mailbox.role === "inbox")
    .reduce((total, mailbox) => total + mailbox.unreadCount, 0);
  return (
    <>
      <SidebarCard wide owner="mail" label="Inbox" icon="inbox" href="/mail" count={unread} />
      <SidebarGroup title="Mailboxes">
        <SidebarRow owner="mail" label="Unread" icon="mail" href="/mail?unread=1" />
        <SidebarRow owner="mail" label="Starred" icon="star" href="/mail?view=starred" />
        <SidebarRow owner="mail" label="Snoozed" icon="clock" href="/mail?view=snoozed" />
        <SidebarRow owner="mail" label="Sent" icon="send" href="/mail?view=sent" />
        <SidebarRow owner="mail" label="Drafts" icon="edit" href="/mail?view=drafts" />
      </SidebarGroup>
      <SidebarGroup title="Agent">
        {decisions ? (
          <SidebarRow
            owner="mail"
            label="Decisions"
            icon="hand"
            href="/mail/review"
            count={count || undefined}
          />
        ) : null}
        <SidebarRow owner="mail" label="Chat" icon="comment" href="/mail/chat" />
      </SidebarGroup>
    </>
  );
}

function FinanceSidebar() {
  const assistant = useAssistantBadge();
  return (
    <>
      <SidebarCard wide owner="finances" label="Overview" icon="grid" href="/finances" />
      <View style={styles.cards}>
        <SidebarCard
          owner="finances"
          label="Spending"
          icon="categoryDollar"
          href="/finances/spending"
        />
        <SidebarCard
          owner="finances"
          label="Activity"
          icon="history"
          href="/finances/assistant?view=Activity"
        />
      </View>
      <SidebarGroup title="Money">
        <SidebarRow
          owner="finances"
          label="Transactions"
          icon="receipt"
          href="/finances/transactions"
        />
        <SidebarRow owner="finances" label="Accounts" icon="finances" href="/finances/accounts" />
      </SidebarGroup>
      <SidebarGroup title="Planning">
        <SidebarRow owner="finances" label="Budget" icon="wallet" href="/finances/plan" />
        <SidebarRow
          owner="finances"
          label="Cash flow"
          icon="calendar"
          href="/finances/plan?view=Cash+flow"
        />
        <SidebarRow
          owner="finances"
          label="Wealth"
          icon="target"
          href="/finances/plan?view=Wealth"
        />
      </SidebarGroup>
      <SidebarGroup title="Agent">
        <SidebarRow
          owner="finances"
          label="Assistant"
          icon="star"
          href="/finances/assistant"
          badge={assistant}
        />
      </SidebarGroup>
    </>
  );
}

function NotesSidebar() {
  const pages = useNotes({ view: "all", parentId: "none", limit: 100 });
  const recent = useNotes({ view: "recent", limit: 100 });
  const pinned = recent.data?.pages.filter(({ pinnedAt }) => pinnedAt) ?? [];
  const top = pages.data?.pages.filter(({ pinnedAt }) => !pinnedAt) ?? [];
  const row = (page: NoteSummary) => (
    <SidebarRow
      key={page.id}
      owner="notes"
      label={noteTitle(page)}
      icon={page.kind === "collection" ? "grid" : "note"}
      href={`/notes/page?id=${page.id}`}
    />
  );
  return (
    <>
      <SidebarCard wide owner="notes" label="Recent" icon="clock" href="/notes" />
      {pinned.length > 0 && (
        <SidebarGroup title="Pinned" id="notes-pinned">
          {pinned.slice(0, collectionLimit).map(row)}
        </SidebarGroup>
      )}
      <SidebarGroup title="Pages" id="notes-pages">
        <SidebarRow owner="notes" label="All pages" icon="views" href="/notes/pages" />
        {top.slice(0, collectionLimit).map(row)}
      </SidebarGroup>
      <SidebarGroup title="More">
        <SidebarRow owner="notes" label="Collections" icon="grid" href="/notes/collections" />
        <SidebarRow owner="notes" label="Trash" icon="trash" href="/notes/trash" />
      </SidebarGroup>
    </>
  );
}

/**
 * The per-workspace sidebar: its main destinations as cards, then its collections with their
 * counts. The page title in the app bar names the page, so the sidebar carries no title.
 */
export function ShellSidebar({ owner }: { owner: WorkspaceWithPages }) {
  const label = workspaces.find((workspace) => workspace.id === owner)?.label ?? owner;
  return (
    <View role="navigation" aria-label={`${label} pages`} style={styles.sidebar}>
      <ScrollView
        contentContainerStyle={styles.content}
        {...({ dataSet: { fadingScroll: "" } } as object)}
      >
        <View style={styles.pages}>
          {owner === "tasks" ? (
            <TasksSidebar />
          ) : owner === "mail" ? (
            <MailSidebar />
          ) : owner === "notes" ? (
            <NotesSidebar />
          ) : (
            <FinanceSidebar />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

export const sidebarWidth = 232;
const styles = StyleSheet.create({
  sidebar: { width: sidebarWidth },
  content: { paddingHorizontal: 8, paddingVertical: 12 },
  pages: { gap: 8 },
  cards: { flexDirection: "row", gap: 8 },
  card: { borderRadius: radius.menu, padding: 12 },
  wideCard: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10 },
  halfCard: { flex: 1, minWidth: 0, minHeight: 60, justifyContent: "space-between", gap: 6 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: "600" },
  cardLabel: { fontSize: 13, fontWeight: "600" },
  cardCount: { fontSize: 15, fontWeight: "600" },
  group: { gap: 1, marginTop: 8 },
  groupHeader: {
    minHeight: 30,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  groupTitle: { fontSize: 12, fontWeight: "600" },
  row: {
    minHeight: 34,
    borderRadius: radius.control,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  rowLabel: { flex: 1, fontSize: 14, fontWeight: "500" },
  rowCount: { fontSize: 13 },
  badge: {
    minWidth: 22,
    paddingHorizontal: 6,
    borderRadius: 11,
    overflow: "hidden",
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 22,
  },
});
