import { taskSchema } from "@personal-os/domain";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import snapshots from "./qa-snapshots.json";
import { projectFixtureTasks } from "./task-projection";

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-11-12T16:00:00Z") }));
afterEach(() => vi.useRealTimers());
const task = (overrides: Record<string, unknown>) =>
  taskSchema.parse({ ...snapshots["/v1/tasks"].items[0], ...overrides });
const project = (records: ReturnType<typeof task>[], query: string) =>
  projectFixtureTasks(records, [], new URLSearchParams(query), "America/New_York");
it("keeps open tasks out of history and deleted tasks exclusively in trash", () => {
  const open = task({ lifecycle: "open", deletedAt: null });
  const done = task({
    lifecycle: "completed",
    completedAt: "2026-11-12T15:00:00Z",
    deletedAt: null,
  });
  const trash = task({ lifecycle: "open", deletedAt: "2026-11-12T15:00:00Z" });
  expect(project([open, done, trash], "view=history").map((x) => x.record)).toEqual([done]);
  expect(project([open, done, trash], "view=trash").map((x) => x.record)).toEqual([trash]);
});
it("includes today's overdue times and reservations using API filter semantics", () => {
  const overdue = task({ lifecycle: "open", dueAt: "2026-11-12T15:00:00Z", deletedAt: null });
  const future = task({ lifecycle: "open", dueAt: "2026-11-12T20:00:00Z", deletedAt: null });
  const reserved = task({
    lifecycle: "open",
    dueAt: null,
    scheduledAt: "2026-11-12T18:00:00Z",
    deletedAt: null,
  });
  expect(project([overdue, future], "due=overdue").map((x) => x.record)).toEqual([overdue]);
  expect(project([overdue, future], "due=today")).toHaveLength(2);
  expect(project([reserved], "view=today")).toHaveLength(1);
  expect(project([reserved], "view=upcoming")).toHaveLength(0);
});
