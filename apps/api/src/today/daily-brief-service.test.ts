import type { Task, TaskListQuery } from "@personal-os/domain";
import { createDailyBriefService, listAllIncompleteReminders } from "./daily-brief-service.js";

const taskBase: Task = {
  activeReminder: false,
  cancelledAt: null,
  completedAt: null,
  createdAt: "2026-08-12T12:00:00.000Z",
  deletedAt: null,
  dueAt: null,
  estimateMinutes: 15,
  id: "00000000-0000-4000-8000-000000000001",
  legacyStatus: "inbox",
  lifecycle: "open",
  listId: "10000000-0000-4000-8000-000000000001",
  notes: null,
  priority: "medium",
  projectId: null,
  revision: 1,
  scheduledAt: null,
  source: {
    accountId: null,
    provider: "local",
    remoteId: "00000000-0000-4000-8000-000000000001",
    revision: "1",
    sourceType: "task",
  },
  tags: [],
  timezone: "UTC",
  title: "Task",
  updatedAt: "2026-08-12T12:00:00.000Z",
  why: null,
};

function task(sequence: number, values: Partial<Task> = {}): Task {
  const id = `00000000-0000-4000-8000-${sequence.toString().padStart(12, "0")}`;
  return {
    ...taskBase,
    ...values,
    id,
    source: { ...taskBase.source, remoteId: id },
    title: values.title ?? `Task ${sequence}`,
  };
}

function planningDatabase() {
  return {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [{ end: 17 * 60, start: 9 * 60 }] }),
      }),
    }),
  } as never;
}

describe("daily brief task material", () => {
  it("includes older relevant open and completed Tasks beyond the first page", async () => {
    const newestOpen = Array.from({ length: 100 }, (_, index) => task(index + 1));
    const olderOverdue = task(101, {
      createdAt: "2026-01-01T12:00:00.000Z",
      dueAt: "2026-08-11T15:00:00.000Z",
      priority: "high",
      title: "Older overdue priority",
    });
    const newestCompleted = Array.from({ length: 100 }, (_, index) =>
      task(index + 201, {
        completedAt: "2026-08-12T12:30:00.000Z",
        lifecycle: "completed",
        legacyStatus: "completed",
      }),
    );
    const olderCompleted = task(301, {
      completedAt: "2026-08-12T13:00:00.000Z",
      lifecycle: "completed",
      legacyStatus: "completed",
      title: "Older completed Task",
    });
    const listTasks = vi.fn(async (_userId: string, query: TaskListQuery) => {
      if (query.lifecycle === "open") {
        return query.cursor
          ? { items: [olderOverdue], nextCursor: null }
          : { items: newestOpen, nextCursor: "open-page-2" };
      }
      return query.cursor
        ? { items: [olderCompleted], nextCursor: null }
        : { items: newestCompleted, nextCursor: "completed-page-2" };
    });
    const dailyBrief = createDailyBriefService({
      db: planningDatabase(),
      listEvents: async () => [],
      listReminders: async () => [],
      listTasks,
      now: () => new Date("2026-08-12T14:00:00.000Z"),
    });

    const brief = await dailyBrief.dailyBrief(
      "20000000-0000-4000-8000-000000000001",
      "America/New_York",
    );

    expect(brief.tasks).toHaveLength(101);
    expect(brief.completedTasks).toHaveLength(101);
    expect(brief.recommendedTasks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          task: expect.objectContaining({ id: olderOverdue.id }),
          urgency: "overdue",
        }),
      ]),
    );
    expect(brief.completedTasks.map(({ id }) => id)).toContain(olderCompleted.id);
    expect(listTasks).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ cursor: "open-page-2", lifecycle: "open" }),
    );
    expect(listTasks).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ cursor: "completed-page-2", lifecycle: "completed" }),
    );
  });

  it("fails instead of publishing a partial brief when a Task cursor repeats", async () => {
    const dailyBrief = createDailyBriefService({
      db: planningDatabase(),
      listEvents: async () => [],
      listReminders: async () => [],
      listTasks: async () => ({ items: [task(1)], nextCursor: "same-cursor" }),
      now: () => new Date("2026-08-12T14:00:00.000Z"),
    });

    await expect(
      dailyBrief.dailyBrief("20000000-0000-4000-8000-000000000001", "UTC"),
    ).rejects.toThrow("repeated cursor");
  });
});

describe("daily brief source calendar dates", () => {
  it.each([11, 12, 13])("does not leak the October 12 holiday into October %s", async (day) => {
    const holiday = {
      id: "holiday",
      provider: "google",
      allDay: true,
      startsAt: "2026-10-12T00:00:00Z",
      endsAt: "2026-10-13T00:00:00Z",
      timezone: "UTC",
    };
    const service = createDailyBriefService({
      db: planningDatabase(),
      listEvents: async () => [holiday] as never,
      listReminders: async () => [],
      listTasks: async () => [],
      now: () => new Date(`2026-10-${day}T16:00:00Z`),
    });
    const brief = await service.dailyBrief("owner", "America/New_York");
    expect(brief.tomorrow.map((event) => event.id)).toEqual(day === 11 ? ["holiday"] : []);
    expect(brief.allDay.map((event) => event.id)).toEqual(day === 12 ? ["holiday"] : []);
  });
});

describe("listAllIncompleteReminders", () => {
  it("reads every page so the oldest overdue reminders are never dropped", async () => {
    const newest = Array.from({ length: 100 }, (_, index) => ({ id: `new-${index}` }));
    const oldestOverdue = { id: "oldest-overdue" };
    const list = vi.fn(async (_userId: string, query: { cursor?: string }) =>
      query.cursor
        ? { items: [oldestOverdue], nextCursor: null }
        : { items: newest, nextCursor: "page-2" },
    );
    const reminders = await listAllIncompleteReminders(list as never)("user");
    expect(reminders.truncated).toBe(false);
    expect(reminders.items).toHaveLength(101);
    expect(reminders.items.at(-1)).toEqual(oldestOverdue);
    expect(list).toHaveBeenNthCalledWith(1, "user", { completed: false, limit: 100 });
    expect(list).toHaveBeenNthCalledWith(2, "user", {
      completed: false,
      cursor: "page-2",
      limit: 100,
    });
  });

  it("returns what it read with a truncated flag instead of failing the brief", async () => {
    let page = 0;
    const endless = vi.fn(async () => {
      page += 1;
      return { items: [{ id: `r-${page}` }], nextCursor: `page-${page + 1}` };
    });
    const capped = await listAllIncompleteReminders(endless as never)("user");
    expect(capped).toEqual({ items: expect.any(Array), truncated: true });
    expect(capped.items).toHaveLength(20);
    const repeating = vi.fn(async () => ({ items: [{ id: "same" }], nextCursor: "loop" }));
    const repeated = await listAllIncompleteReminders(repeating as never)("user");
    expect(repeated.truncated).toBe(true);
    expect(repeated.items).toHaveLength(2);
  });

  it("reports reminder coverage on the brief", async () => {
    const service = createDailyBriefService({
      db: planningDatabase(),
      listEvents: async () => [],
      listReminders: async () => ({ items: [], truncated: true }),
      listTasks: async () => [],
      now: () => new Date("2026-10-12T16:00:00Z"),
    });
    const brief = await service.dailyBrief("owner", "America/New_York");
    expect(brief.reminderCoverage).toEqual({ read: 0, truncated: true });
  });

  it("reads only the parts a connection may see, and names the rest", async () => {
    const listEvents = vi.fn(async () => []);
    const listReminders = vi.fn(async () => []);
    const listTasks = vi.fn(async () => []);
    const service = createDailyBriefService({
      db: planningDatabase(),
      listEvents,
      listReminders,
      listTasks,
      now: () => new Date("2026-10-12T16:00:00Z"),
    });
    const limited = await service.dailyBrief("owner", "UTC", new Set(["automations:read"]));
    expect(limited.withheld).toEqual(["calendar", "reminders", "tasks"]);
    for (const read of [listEvents, listReminders, listTasks]) expect(read).not.toHaveBeenCalled();
    expect(limited).not.toHaveProperty("capacity");
    const full = await service.dailyBrief("owner", "UTC");
    expect(full).not.toHaveProperty("withheld");
    expect(full).toHaveProperty("capacity.availableMinutes");
    expect(listEvents).toHaveBeenCalled();
    expect(listReminders).toHaveBeenCalled();
  });
});
