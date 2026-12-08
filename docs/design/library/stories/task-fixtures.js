export const taskUser = { timezone: "UTC", planningTimezone: "UTC" };
export const taskLists = [
  { id: "inbox", name: "Inbox", kind: "inbox", icon: "list", availability: "active", revision: 1 },
  {
    id: "studio",
    name: "Studio",
    kind: "custom",
    icon: "list",
    availability: "active",
    revision: 1,
  },
].map((list) => ({
  ...list,
  createdAt: "2026-12-04T09:00:00Z",
  updatedAt: "2026-12-04T09:00:00Z",
}));
const listeners = new Set();
let tasks = ["Return library books", "Plan a walk", "Water the plants"].map((title, i) => ({
  id: "task-" + i,
  source: { provider: "local" },
  title,
  listId: "inbox",
  projectId: null,
  priority: "medium",
  revision: 1,
  completedAt: i === 2 ? "2026-12-05T09:00:00Z" : null,
  lifecycle: i === 2 ? "completed" : "open",
  notes: null,
  dueAt: null,
  scheduledAt: null,
  tags: [],
  createdAt: "2026-12-04T09:00:00Z",
  updatedAt: "2026-12-04T09:00:00Z",
  deletedAt: null,
  estimateMinutes: 15,
}));
export const readTasks = () => tasks;
export function subscribeTasks(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function publish(next) {
  tasks = next;
  for (const listener of listeners) listener();
}
function update(id, changes) {
  const task = tasks.find((item) => item.id === id);
  const next = { ...task, ...changes, revision: task.revision + 1 };
  publish(tasks.map((item) => (item.id === id ? next : item)));
  return next;
}
export const taskApi = {
  listTaskLists: async () => ({ items: taskLists, nextCursor: null }),
  listTaskProjects: async () => ({ items: [], nextCursor: null }),
  async createTask(fields) {
    const now = new Date().toISOString();
    const task = {
      ...fields,
      id: crypto.randomUUID(),
      listId: fields.listId ?? "inbox",
      revision: 1,
      source: { provider: "local" },
      completedAt: null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    publish([...tasks, task]);
    return task;
  },
  updateTask: async (id, changes) => update(id, changes),
  completeTask: async (id) =>
    update(id, { lifecycle: "completed", completedAt: new Date().toISOString() }),
  reopenTask: async (id) => update(id, { lifecycle: "open", completedAt: null }),
  cancelTask: async (id) => update(id, { lifecycle: "cancelled" }),
  trashTask: async (id) => update(id, { deletedAt: new Date().toISOString() }),
  restoreTask: async (id) => update(id, { deletedAt: null }),
  async createTaskList(fields) {
    const list = {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...fields,
      id: crypto.randomUUID(),
      kind: "custom",
      availability: "active",
      revision: 1,
    };
    taskLists.push(list);
    return list;
  },
};
