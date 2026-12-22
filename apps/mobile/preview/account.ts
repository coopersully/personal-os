import {
  type CreateTaskInput,
  getDefaultWorkspacePreferences,
  type Task,
  type TaskWorkspaceQuery,
} from "@personal-os/domain";

export const listId = crypto.randomUUID();
const titles = [
  "Send the guest list",
  "Check the projection",
  "Deliver the final cut",
  "Print the programs",
  "Book the cinema",
  "Confirm the crew",
  "Approve the poster",
  "Finish the edit",
];
function createTask(input: Partial<CreateTaskInput> & { title: string }): Task {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  return {
    id,
    priority: "medium",
    notes: null,
    why: null,
    tags: [],
    dueAt: null,
    scheduledAt: null,
    estimateMinutes: null,
    timezone: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    completedAt: input.lifecycle === "completed" ? now : null,
    cancelledAt: null,
    projectId: null,
    listId,
    lifecycle: "open",
    legacyStatus: null,
    revision: 1,
    source: { accountId: null, provider: "local", remoteId: id, revision: "1", sourceType: "task" },
    ...input,
    activeReminder: input.activeReminder ?? false,
  };
}
const tasks = new Map(
  titles.map((title, i) => {
    const task = createTask({ title, lifecycle: i < 4 ? "open" : "completed" });
    return [task.id, task];
  }),
);
const priority = { high: 0, medium: 1, low: 2 };
function listTaskWorkspace(q: Partial<TaskWorkspaceQuery>) {
  const today = new Date().toISOString().slice(0, 10);
  const status = q.status || "open_and_completed";
  const matching = [...tasks.values()].filter((t) => {
    if (
      t.deletedAt ||
      (status !== "all" &&
        !(status === "open_and_completed" ? t.lifecycle !== "cancelled" : status === t.lifecycle))
    )
      return false;
    if ((q.priority && q.priority !== t.priority) || (q.tag && !t.tags.includes(q.tag)))
      return false;
    if (
      q.query &&
      ![t.title, t.notes, ...t.tags].join(" ").toLowerCase().includes(q.query.toLowerCase())
    )
      return false;
    const due = t.dueAt?.slice(0, 10);
    if (
      (q.due === "today" && !(due && due <= today)) ||
      (q.due === "overdue" && !(due && due < today && t.lifecycle === "open")) ||
      (q.due === "dated" && !due) ||
      (q.due === "none" && due)
    )
      return false;
    if ((q.reserved === "scheduled" && !t.scheduledAt) || (q.reserved === "none" && t.scheduledAt))
      return false;
    return (
      (!q.dueAfter || (!!t.dueAt && t.dueAt >= q.dueAfter)) &&
      (!q.dueBefore || (!!t.dueAt && t.dueAt <= q.dueBefore)) &&
      (!q.scheduledAfter || (!!t.scheduledAt && t.scheduledAt >= q.scheduledAfter)) &&
      (!q.scheduledBefore || (!!t.scheduledAt && t.scheduledAt <= q.scheduledBefore))
    );
  });
  function sortValue(t: Task) {
    switch (q.sort) {
      case "title":
        return t.title.toLowerCase();
      case "date":
        return t.dueAt ?? "~";
      case "reserved":
        return t.scheduledAt ?? "~";
      case "estimate":
        return t.estimateMinutes ?? Infinity;
      case "oldest":
        return t.createdAt;
      case "newest":
        return -Date.parse(t.createdAt);
      case "priority":
        return priority[t.priority];
      default:
        return Number(t.lifecycle !== "open") * 10 + priority[t.priority];
    }
  }
  const items = matching
    .sort((a, b) => {
      const x = sortValue(a),
        y = sortValue(b);
      return x < y ? -1 : x > y ? 1 : 0;
    })
    .map((record) => ({
      kind: "task",
      record,
      deletedAt: null,
      readOnly: false,
      relevantAt: record.dueAt,
      groupKey:
        q.group === "list"
          ? listId
          : q.group === "date"
            ? (record.dueAt?.slice(0, 10) ?? "none")
            : "none",
    }));
  if (q.group && q.group !== "none") items.sort((a, b) => a.groupKey.localeCompare(b.groupKey));
  return { items, total: items.length, nextCursor: null };
}
function update(id: string, patch: Partial<Task>) {
  const before = tasks.get(id);
  if (!before) throw Error("Unknown sample task");
  const next = {
    ...before,
    ...patch,
    updatedAt: new Date().toISOString(),
    revision: before.revision + 1,
  };
  tasks.set(id, next);
  return next;
}
let preferences = getDefaultWorkspacePreferences("tasks");
const api = {
  listTaskWorkspace,
  listTaskLists: () => ({
    items: [
      { id: listId, name: "Premiere night", icon: "list", availability: "active", kind: "inbox" },
    ],
    nextCursor: null,
  }),
  listTaskProjects: () => ({ items: [], nextCursor: null }),
  getWorkspaceSettings: () => ({ preferences, revision: 1 }),
  updateWorkspaceSettings: (
    _workspace: string,
    input: { preferences: Partial<typeof preferences> },
  ) => {
    preferences = { ...preferences, ...input.preferences };
  },
  getTask: (id: string) => tasks.get(id),
  updateTask: update,
  createTask: (input: CreateTaskInput) => {
    const t = createTask(input);
    tasks.set(t.id, t);
    return t;
  },
  completeTask: (id: string) =>
    update(id, { lifecycle: "completed", completedAt: new Date().toISOString() }),
  reopenTask: (id: string) =>
    update(id, { lifecycle: "open", cancelledAt: null, completedAt: null }),
  cancelTask: (id: string) =>
    update(id, { lifecycle: "cancelled", cancelledAt: new Date().toISOString() }),
  skipTask: (id: string) => ({
    next: null,
    task: update(id, { lifecycle: "cancelled", cancelledAt: new Date().toISOString() }),
  }),
  trashTask: (id: string) => update(id, { deletedAt: new Date().toISOString() }),
  restoreTask: (id: string) => update(id, { deletedAt: null }),
};
const account = {
  // Signed in so account-scoped reads and completion run against the disposable records.
  state: {
    status: "signedIn",
    user: { id: "00000000-0000-4000-8000-000000000001", planningTimezone: "UTC", theme: "light" },
  },
  session: { api: () => api },
};
export const useAuth = () => account;
export const useOptionalAuth = useAuth;
