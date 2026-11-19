import type { Reminder, Task, TaskWorkspaceItem } from "@personal-os/domain";

export function projectFixtureTasks(
  tasks: Task[],
  reminders: Reminder[],
  query: URLSearchParams,
  timezone: string,
): TaskWorkspaceItem[] {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
  const day = (date: string | null) =>
    date ? new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date(date)) : null;
  const view = query.get("view") ?? "all";
  const status = query.get("status") ?? (["history", "trash"].includes(view) ? "all" : "open");
  const records: TaskWorkspaceItem[] = [
    ...tasks.map((record) => ({
      kind: "task" as const,
      record,
      groupKey: "none",
      relevantAt: record.dueAt,
      readOnly: false,
      deletedAt: record.deletedAt,
    })),
    ...reminders.map((record) => ({
      kind: "reminder" as const,
      record,
      groupKey: "none",
      relevantAt: record.dueAt,
      readOnly: false,
      deletedAt: null,
    })),
  ];
  const rows = records.filter((item) => {
    const { record } = item;
    const lifecycle =
      item.kind === "task" ? item.record.lifecycle : record.completedAt ? "completed" : "open";
    if (view === "history" && lifecycle === "open") return false;
    const dueDay = day(record.dueAt);
    const due = query.get("due");
    const scheduled = item.kind === "task" ? item.record.scheduledAt : null;
    if (view === "trash" ? !item.deletedAt : item.deletedAt) return false;
    if (
      status !== "all" &&
      (status === "open_and_completed" ? lifecycle === "cancelled" : lifecycle !== status)
    )
      return false;
    if (query.get("kind") && query.get("kind") !== "all" && query.get("kind") !== item.kind)
      return false;
    if (
      query.get("query") &&
      !`${record.title} ${record.notes ?? ""}`
        .toLowerCase()
        .includes(query.get("query")?.toLowerCase() ?? "")
    )
      return false;
    if (query.get("priority") && record.priority !== query.get("priority")) return false;
    if (query.get("listId") && (item.kind !== "task" || item.record.listId !== query.get("listId")))
      return false;
    if (
      query.get("projectId") &&
      (item.kind !== "task" || item.record.projectId !== query.get("projectId"))
    )
      return false;
    if (
      query.get("tag") &&
      (item.kind !== "task" || !item.record.tags.includes(query.get("tag") ?? ""))
    )
      return false;
    if (
      (view === "today" && (!dueDay || dueDay > today) && day(scheduled) !== today) ||
      (view === "upcoming" &&
        (!dueDay || dueDay <= today) &&
        (!scheduled || (day(scheduled) ?? "") <= today))
    )
      return false;
    if (
      (due === "today" && (!dueDay || dueDay > today)) ||
      (due === "overdue" &&
        (!record.dueAt || Date.parse(record.dueAt) >= Date.now() || lifecycle !== "open")) ||
      (due === "none" && dueDay) ||
      (due === "dated" && !dueDay)
    )
      return false;
    if (
      (query.get("reserved") === "scheduled" && !scheduled) ||
      (query.get("reserved") === "none" && scheduled)
    )
      return false;
    for (const [prefix, value] of [
      ["due", record.dueAt],
      ["scheduled", scheduled],
    ] as const) {
      const after = query.get(`${prefix}After`),
        before = query.get(`${prefix}Before`);
      if (
        (after && (!value || Date.parse(value) < Date.parse(after))) ||
        (before && (!value || Date.parse(value) > Date.parse(before)))
      )
        return false;
    }
    return true;
  });
  const sort = query.get("sort");
  const priorities = { high: 0, medium: 1, low: 2, none: 3 };
  rows.sort((a, b) => {
    if (sort === "estimate")
      return (
        (a.kind === "task" ? (a.record.estimateMinutes ?? Infinity) : Infinity) -
        (b.kind === "task" ? (b.record.estimateMinutes ?? Infinity) : Infinity)
      );
    if (sort === "title") return a.record.title.localeCompare(b.record.title);
    if (sort === "priority") return priorities[a.record.priority] - priorities[b.record.priority];
    if (sort === "newest" || sort === "oldest")
      return a.record.createdAt.localeCompare(b.record.createdAt) * (sort === "newest" ? -1 : 1);
    if (sort === "date" || sort === "auto")
      return (a.record.dueAt ?? "9999").localeCompare(b.record.dueAt ?? "9999");
    if (sort === "reserved")
      return (a.kind === "task" ? (a.record.scheduledAt ?? "9999") : "9999").localeCompare(
        b.kind === "task" ? (b.record.scheduledAt ?? "9999") : "9999",
      );
    return 0;
  });
  return rows.map((item) => ({
    ...item,
    groupKey:
      query.get("group") === "date"
        ? (day(item.record.dueAt) ?? "none")
        : query.get("group") === "list" && item.kind === "task"
          ? item.record.listId
          : query.get("group") === "project" && item.kind === "task"
            ? (item.record.projectId ?? "none")
            : "none",
  }));
}
