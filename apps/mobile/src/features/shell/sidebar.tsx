import { type TaskList, type TaskProject, taskDirectoryRecordPath } from "@personal-os/domain";
import { ScrollView, StyleSheet, View } from "react-native";
import type { WorkspaceWithPages } from "../../navigation/workspace-pages";
import { workspaces } from "../../theme";
import { useMailDecisionCount } from "../decisions/mail-asking";
import { useAssistantBadge } from "../finances/conversation-unread";
import { useMailAccounts } from "../mail/data";
import { containerDirectory, projectDisplayNames } from "../tasks/container-directory";
import { useTaskResources } from "../tasks/data";
import { browseScopes, useItemCounts } from "../tasks/navigation-counts";
import { NotesSidebar, NotesSidebarFoot } from "./notes-sidebar";
import { SidebarCard, SidebarGroup, SidebarRow } from "./sidebar-parts";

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
        <SidebarRow owner="tasks" label="Progress" icon="history" href="/tasks/progress" />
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
  const { count } = useMailDecisionCount();
  const accounts = useMailAccounts();
  const unread = accounts.data
    ?.flatMap((account) => account.mailboxes)
    .filter((mailbox) => mailbox.role === "inbox")
    .reduce((total, mailbox) => total + mailbox.unreadCount, 0);
  return (
    <>
      <SidebarCard
        wide
        owner="mail"
        label="Overview"
        icon="grid"
        href="/mail/overview"
        count={count || undefined}
      />
      <SidebarCard wide owner="mail" label="Inbox" icon="inbox" href="/mail" count={unread} />
      <SidebarGroup title="Mailboxes">
        <SidebarRow owner="mail" label="Unread" icon="mail" href="/mail?unread=1" />
        <SidebarRow owner="mail" label="Starred" icon="star" href="/mail?view=starred" />
        <SidebarRow owner="mail" label="Snoozed" icon="clock" href="/mail?view=snoozed" />
        <SidebarRow owner="mail" label="Sent" icon="send" href="/mail?view=sent" />
        <SidebarRow owner="mail" label="Drafts" icon="edit" href="/mail?view=drafts" />
      </SidebarGroup>
      <SidebarGroup title="More">
        <SidebarRow owner="mail" label="Progress" icon="history" href="/mail/progress" />
      </SidebarGroup>
      <SidebarGroup title="Agent">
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
        <SidebarRow owner="finances" label="Progress" icon="history" href="/finances/progress" />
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
      {owner === "notes" && <NotesSidebarFoot />}
    </View>
  );
}

export const sidebarWidth = 232;
const styles = StyleSheet.create({
  sidebar: { width: sidebarWidth },
  content: { paddingHorizontal: 8, paddingVertical: 12 },
  pages: { gap: 8 },
  cards: { flexDirection: "row", gap: 8 },
});
