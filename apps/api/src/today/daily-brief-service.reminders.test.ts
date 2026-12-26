import type { Reminder } from "@personal-os/domain";
import { createDailyBriefService } from "./daily-brief-service.js";

function planningDatabase() {
  return {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [] }),
      }),
    }),
  } as never;
}

function reminder(id: string, dueAt: string | null, completedAt: string | null = null) {
  return { completedAt, dueAt, id, title: id } as unknown as Reminder;
}

describe("daily brief reminders", () => {
  it("sorts open reminders into overdue, later today, and anytime", async () => {
    const dailyBrief = createDailyBriefService({
      db: planningDatabase(),
      listEvents: async () => [],
      listReminders: async () => [
        reminder("overdue", "2026-08-12T13:00:00.000Z"),
        reminder("later-today", "2026-08-12T20:00:00.000Z"),
        reminder("tomorrow", "2026-08-13T12:00:00.000Z"),
        reminder("anytime", null),
        reminder("done", "2026-08-12T13:00:00.000Z", "2026-08-12T13:30:00.000Z"),
      ],
      listTasks: async () => [],
      now: () => new Date("2026-08-12T14:00:00.000Z"),
    });

    const brief = await dailyBrief.dailyBrief("20000000-0000-4000-8000-000000000001", "UTC");

    expect(brief.overdue.map(({ id }) => id)).toEqual(["overdue"]);
    expect(brief.today.map(({ id }) => id)).toEqual(["later-today"]);
    expect(brief.anytime.map(({ id }) => id)).toEqual(["anytime"]);
  });
});
