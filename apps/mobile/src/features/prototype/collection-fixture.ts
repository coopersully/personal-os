/** Mutable, per-frame copies of synthetic records. Never writes to the QA server. */
export function collectionFixture(
  path: string,
  init: RequestInit | undefined,
  collections: Record<string, { items: Record<string, unknown>[]; nextCursor: null }>,
): Response | undefined {
  const match = path.match(
    /^\/v1\/(task-lists|task-projects|reminders)(?:\/([^/]+))?(?:\/(archive|complete|cancel|reopen|trash|restore))?$/,
  );
  if (!match) return undefined;
  const [, collection = "", id, action] = match;
  const store = collections[collection];
  if (!store) return undefined;
  const key =
    { "task-lists": "taskList", "task-projects": "taskProject", reminders: "reminder" }[
      collection
    ] ?? "record";
  const method = init?.method ?? "GET";
  const input = typeof init?.body === "string" ? JSON.parse(init.body) : {};
  if (!id && method === "GET") return Response.json(store);
  if (!id && method === "POST") {
    const now = new Date().toISOString();
    const record = {
      ...store.items[0],
      archivedAt: null,
      deletedAt: null,
      completedAt: null,
      cancelledAt: null,
      availability: "active",
      kind: "list",
      color: null,
      description: null,
      icon: "list",
      notes: null,
      priority: "none",
      dueAt: null,
      timezone: null,
      targetDate: null,
      why: null,
      ...input,
      id: crypto.randomUUID(),
      revision: 1,
      lifecycle: "open",
      createdAt: now,
      updatedAt: now,
      source: {
        provider: "local",
        remoteId: null,
        accountId: null,
        revision: "1",
        sourceType:
          collection === "reminders"
            ? "reminder"
            : collection === "task-lists"
              ? "task_list"
              : "task_project",
      },
    };
    store.items.push(record);
    return Response.json({ [key]: record });
  }
  const index = store.items.findIndex((item) => item.id === id);
  const current = store.items[index];
  if (!current) return Response.json({ message: "Record not found" }, { status: 404 });
  if (method === "DELETE") {
    store.items.splice(index, 1);
    return new Response(null, { status: 204 });
  }
  if (method === "PATCH" || (method === "POST" && action)) {
    const lifecycle = action
      ? {
          archive: "archived",
          complete: "completed",
          cancel: "cancelled",
          reopen: "open",
          trash: "trashed",
          restore: "open",
        }[action]
      : current.lifecycle;
    store.items[index] = {
      ...current,
      ...input,
      lifecycle:
        action === "archive" || action === "trash" || action === "restore"
          ? current.lifecycle
          : lifecycle,
      availability: action === "archive" ? "archived" : current.availability,
      archivedAt: action === "archive" ? new Date().toISOString() : current.archivedAt,
      completedAt:
        action === "complete"
          ? input.completed === false
            ? null
            : new Date().toISOString()
          : current.completedAt,
      deletedAt:
        action === "trash"
          ? new Date().toISOString()
          : action === "restore"
            ? null
            : current.deletedAt,
      revision: Number(current.revision ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
  }
  return Response.json({ [key]: store.items[index] });
}
