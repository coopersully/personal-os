import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  reminders,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  updateTaskInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, asc, eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createTaskService } from "./service.js";

const NY = "America/New_York";

/** A repeating Task adds exactly one next occurrence when it is completed. */
describe.sequential("repeating tasks", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let tasks: ReturnType<typeof createTaskService>;
  let clock = new Date("2026-12-21T15:00:00.000Z");
  let owner = "";
  const as = () => ({
    principal: {
      actorId: owner,
      actorType: "user",
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      userId: owner,
    } satisfies Principal,
    requestId: "request",
  });

  async function series(seriesId: string) {
    return database.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.userId, owner), eq(reminders.taskSeriesId, seriesId)))
      .orderBy(asc(reminders.taskOccurrenceDate));
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [created] = await database.db
      .insert(users)
      .values({
        displayName: "owner",
        email: "owner@example.com",
        passwordHash: "unused",
        planningTimezone: NY,
      })
      .returning();
    owner = created?.id ?? "";
    tasks = createTaskService({ db: database.db, movePreviewSecret: "secret", now: () => clock });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("keeps deadline intent after a spring gap, a skipped occurrence and a one-off edit", async () => {
    clock = new Date("2027-03-13T08:00:00Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        title: "Open greenhouse",
        dueAt: "2027-03-13T07:30:00Z",
        timezone: NY,
        recurrence: {
          basis: "calendar",
          frequency: "daily",
          interval: 1,
          minuteOfDay: 570,
          startsOn: "2027-03-13",
          timeZone: NY,
        },
      }),
      as(),
    );
    await tasks.complete(task.id, {}, as());
    const [gap] = await series(task.id);
    if (!gap) throw new Error("Missing gap occurrence");
    expect(gap?.dueAt?.toISOString()).toBe("2027-03-14T07:30:00.000Z");
    expect(gap?.taskDeadlineIntent).toEqual({ dayOffset: 0, minute: 150 });
    clock = new Date("2027-03-14T08:00:00Z");
    await tasks.skip(gap.id, {}, as());
    const [, restored] = await series(task.id);
    if (!restored) throw new Error("Missing restored occurrence");
    expect(restored.dueAt?.toISOString()).toBe("2027-03-15T06:30:00.000Z");
    await tasks.update(
      restored.id,
      updateTaskInputSchema.parse({
        dueAt: "2027-03-15T12:00:00Z",
        timezone: NY,
        applyTo: "occurrence",
      }),
      as(),
    );
    await tasks.complete(restored.id, {}, as());
    const [, , later] = await series(task.id);
    if (!later) throw new Error("Missing later occurrence");
    expect(later.dueAt?.toISOString()).toBe("2027-03-16T06:30:00.000Z");
    await tasks.update(
      later.id,
      updateTaskInputSchema.parse({
        dueAt: "2027-03-17T13:00:00Z",
        timezone: NY,
        applyTo: "series",
      }),
      as(),
    );
    await tasks.complete(later.id, {}, as());
    const [, , , changed] = await series(task.id);
    if (!changed) throw new Error("Missing changed occurrence");
    expect(changed.dueAt?.toISOString()).toBe("2027-03-18T13:00:00.000Z");
  });

  it("preserves an older series and asks to check the deadline until an explicit series edit", async () => {
    clock = new Date("2027-03-14T10:00:00Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        title: "Legacy deadline",
        dueAt: "2027-03-14T07:30:00Z",
        timezone: NY,
        recurrence: {
          basis: "calendar",
          frequency: "daily",
          interval: 1,
          startsOn: "2027-03-14",
          timeZone: NY,
        },
      }),
      as(),
    );
    // Simulate a pre-migration row whose original deadline may already have shifted.
    await database.db
      .update(reminders)
      .set({ taskDeadlineIntent: null })
      .where(eq(reminders.id, task.id));
    expect((await tasks.get(task.id, owner)).deadlineNeedsReview).toBe(true);
    await tasks.complete(task.id, {}, as());
    const [next] = await series(task.id);
    if (!next) throw new Error("Missing legacy successor");
    expect(next.dueAt?.toISOString()).toBe("2027-03-15T07:30:00.000Z");
    expect((await tasks.get(next.id, owner)).deadlineNeedsReview).toBe(true);
    await tasks.update(
      next.id,
      updateTaskInputSchema.parse({
        dueAt: "2027-03-15T06:30:00Z",
        timezone: NY,
        applyTo: "series",
      }),
      as(),
    );
    expect((await tasks.get(next.id, owner)).deadlineNeedsReview).toBeUndefined();
  });

  it("stores the rule, adds the next Monday once and keeps the deadline's local time", async () => {
    clock = new Date("2026-12-21T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        dueAt: "2026-12-21T22:00:00.000Z",
        estimateMinutes: 30,
        recurrence: {
          basis: "calendar",
          frequency: "weekly",
          interval: 1,
          startsOn: "2026-12-21",
          timeZone: NY,
        },
        scheduledAt: "2026-12-21T19:00:00.000Z",
        tags: ["home"],
        timezone: NY,
        title: "Take out recycling",
      }),
      as(),
    );
    expect(task).toMatchObject({
      occurrenceDate: "2026-12-21",
      recurrence: { basis: "calendar", frequency: "weekly", skippedDates: [], weekdays: null },
      seriesId: task.id,
    });

    const completed = await tasks.complete(task.id, {}, as());
    const [next] = await series(task.id);
    expect(next).toMatchObject({
      completedAt: null,
      estimateMinutes: 30,
      scheduledAt: null,
      tags: ["home"],
      taskLifecycle: "open",
      taskOccurrenceDate: "2026-12-28",
      taskRevision: 1,
      taskWorkDay: "2026-12-28",
      title: "Take out recycling",
    });
    // 5 PM in New York, a week later.
    expect(next?.dueAt?.toISOString()).toBe("2026-12-28T22:00:00.000Z");

    // Reopening and completing again does not add a second Monday.
    const reopened = await tasks.reopen(task.id, { expectedRevision: completed.revision }, as());
    await tasks.complete(task.id, { expectedRevision: reopened.revision }, as());
    expect(await series(task.id)).toHaveLength(1);

    // The successor continues the same series.
    clock = new Date("2026-12-28T15:00:00.000Z");
    await tasks.complete(next?.id as string, {}, as());
    expect((await series(task.id)).map((row) => row.taskOccurrenceDate)).toEqual([
      "2026-12-28",
      "2027-01-04",
    ]);
  });

  it("moves a late calendar repeat past today instead of adding overdue copies", async () => {
    clock = new Date("2027-01-20T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        recurrence: {
          basis: "calendar",
          frequency: "weekly",
          interval: 1,
          startsOn: "2027-01-04",
          timeZone: NY,
        },
        title: "Water plants",
      }),
      as(),
    );
    await tasks.complete(task.id, {}, as());
    expect((await series(task.id)).map((row) => row.taskOccurrenceDate)).toEqual(["2027-01-25"]);
  });

  it("counts a completion repeat from the day it was done and stops when it ends", async () => {
    clock = new Date("2027-01-10T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        recurrence: {
          basis: "completion",
          endsOn: "2027-01-15",
          frequency: "daily",
          interval: 3,
          startsOn: "2027-01-01",
          timeZone: NY,
        },
        title: "Stretch",
      }),
      as(),
    );
    await tasks.complete(task.id, {}, as());
    const [next] = await series(task.id);
    expect(next?.taskOccurrenceDate).toBe("2027-01-13");
    expect(next?.dueAt).toBeNull();

    clock = new Date("2027-01-13T15:00:00.000Z");
    await tasks.complete(next?.id as string, {}, as());
    expect(await series(task.id)).toHaveLength(1);
  });

  const afterDone = (interval: number, startsOn: string) => ({
    basis: "completion" as const,
    frequency: "daily" as const,
    interval,
    startsOn,
    timeZone: NY,
  });

  it("keeps a completion repeat going when the next one is done early", async () => {
    clock = new Date("2027-01-18T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({ recurrence: afterDone(1, "2027-01-18"), title: "Journal" }),
      as(),
    );
    await tasks.complete(task.id, {}, as());
    const [tomorrow] = await series(task.id);
    expect(tomorrow?.taskOccurrenceDate).toBe("2027-01-19");
    // Tomorrow's, done today as well.
    await tasks.complete(tomorrow?.id as string, {}, as());
    expect(
      (await series(task.id)).map((row) => [row.taskOccurrenceDate, row.taskLifecycle]),
    ).toEqual([
      ["2027-01-19", "completed"],
      ["2027-01-20", "open"],
    ]);
  });

  it("counts from the day it was done when the repeat was made shorter", async () => {
    clock = new Date("2027-01-18T15:00:00.000Z");
    const first = await tasks.create(
      createTaskInputSchema.parse({ recurrence: afterDone(90, "2027-01-18"), title: "Filter" }),
      as(),
    );
    await tasks.complete(first.id, {}, as());
    const [planned] = await series(first.id);
    expect(planned?.taskOccurrenceDate).toBe("2027-04-18");
    await edit(
      { id: planned?.id as string, revision: 1 },
      { recurrence: afterDone(30, "2027-01-18") },
    );
    clock = new Date("2027-01-25T15:00:00.000Z");
    await tasks.complete(planned?.id as string, {}, as());
    const open = async () =>
      (await series(first.id))
        .filter((row) => row.taskLifecycle === "open")
        .map((row) => row.taskOccurrenceDate);
    expect(await open()).toEqual(["2027-02-24"]);

    // The earlier date is still the next one when this one is reopened and done another day.
    await tasks.reopen(planned?.id as string, {}, as());
    clock = new Date("2027-01-26T15:00:00.000Z");
    await tasks.complete(planned?.id as string, {}, as());
    expect(await open()).toEqual(["2027-02-24"]);
  });

  it("keeps going when several are done early on the same day", async () => {
    clock = new Date("2027-01-18T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({ recurrence: afterDone(1, "2027-01-19"), title: "Stretch" }),
      as(),
    );
    let id = task.id;
    for (const expected of ["2027-01-20", "2027-01-21", "2027-01-22"]) {
      await tasks.complete(id, {}, as());
      const open = (await series(task.id)).filter((row) => row.taskLifecycle === "open");
      expect(open.map((row) => row.taskOccurrenceDate)).toEqual([expected]);
      id = open[0]?.id as string;
    }
  });

  it("adds no second one when a reopened repeat is completed on a later day", async () => {
    clock = new Date("2027-01-18T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({ recurrence: afterDone(3, "2027-01-18"), title: "Water" }),
      as(),
    );
    await tasks.complete(task.id, {}, as());
    await tasks.reopen(task.id, {}, as());
    clock = new Date("2027-01-19T15:00:00.000Z");
    await tasks.complete(task.id, {}, as());
    expect((await series(task.id)).map((row) => row.taskOccurrenceDate)).toEqual(["2027-01-21"]);

    // Cancelling the next one ends the repeat. Completing this one again does not bring it back.
    const [next] = await series(task.id);
    await tasks.cancel(next?.id as string, {}, as());
    await tasks.reopen(task.id, {}, as());
    clock = new Date("2027-01-18T15:00:00.000Z");
    await tasks.complete(task.id, {}, as());
    expect((await series(task.id)).map((row) => row.taskLifecycle)).toEqual(["cancelled"]);
  });

  it("adds nothing for a one-off, a cancelled repeat or a repeat that was turned off", async () => {
    clock = new Date("2027-02-01T15:00:00.000Z");
    const rule = {
      basis: "calendar",
      frequency: "daily",
      interval: 1,
      startsOn: "2027-02-01",
      timeZone: NY,
    } as const;
    const oneOff = await tasks.create(createTaskInputSchema.parse({ title: "Once" }), as());
    expect(oneOff).toMatchObject({ occurrenceDate: null, recurrence: null, seriesId: null });
    await tasks.complete(oneOff.id, {}, as());

    const cancelled = await tasks.create(
      createTaskInputSchema.parse({ recurrence: rule, title: "Skip me" }),
      as(),
    );
    await tasks.cancel(cancelled.id, {}, as());
    expect(await series(cancelled.id)).toHaveLength(0);

    const stopped = await tasks.create(
      createTaskInputSchema.parse({ recurrence: rule, title: "Stop me" }),
      as(),
    );
    const off = await tasks.update(
      stopped.id,
      updateTaskInputSchema.parse({ expectedRevision: stopped.revision, recurrence: null }),
      as(),
    );
    expect(off).toMatchObject({ occurrenceDate: "2027-02-01", recurrence: null, seriesId: null });
    await tasks.complete(stopped.id, {}, as());
    expect(await series(stopped.id)).toHaveLength(0);
  });

  it("starts a repeat on an existing Task at the rule's first date", async () => {
    clock = new Date("2027-03-01T15:00:00.000Z");
    const task = await tasks.create(createTaskInputSchema.parse({ title: "Pay rent" }), as());
    const updated = await tasks.update(
      task.id,
      updateTaskInputSchema.parse({
        expectedRevision: task.revision,
        recurrence: {
          basis: "calendar",
          frequency: "monthly",
          interval: 1,
          startsOn: "2027-03-31",
          timeZone: NY,
        },
      }),
      as(),
    );
    expect(updated).toMatchObject({ occurrenceDate: "2027-03-31", seriesId: task.id });
    await tasks.complete(task.id, {}, as());
    expect((await series(task.id)).map((row) => row.taskOccurrenceDate)).toEqual(["2027-04-30"]);
  });

  const weekly = {
    basis: "calendar",
    frequency: "weekly",
    interval: 1,
    startsOn: "2027-04-05",
    timeZone: NY,
  } as const;
  const edit = (task: { id: string; revision: number }, changes: object) =>
    tasks.update(
      task.id,
      updateTaskInputSchema.parse({ expectedRevision: task.revision, ...changes }),
      as(),
    );

  it("keeps an edit to just this one out of later occurrences", async () => {
    clock = new Date("2027-04-05T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        dueAt: "2027-04-05T21:00:00.000Z",
        notes: "Bins out front",
        recurrence: weekly,
        timezone: NY,
        title: "Recycling",
      }),
      as(),
    );
    // A new work day or a resent title is not an edit to the series.
    const moved = await edit(task, { title: "Recycling", workDay: "2027-04-06" });
    expect(moved.occurrenceEdited).toBe(false);
    const alone = await edit(moved, {
      dueAt: "2027-04-06T21:00:00.000Z",
      title: "Recycling and the old sofa",
    });
    expect(alone).toMatchObject({ occurrenceEdited: true, title: "Recycling and the old sofa" });
    // Editing the series carries only what changed, not this one's own title.
    const both = await edit(alone, {
      applyTo: "series",
      notes: "Bins out back",
      title: "Recycling and the old sofa",
    });
    expect(both).toMatchObject({ notes: "Bins out back", occurrenceEdited: true });
    await tasks.complete(task.id, {}, as());
    const [next] = await series(task.id);
    expect(next).toMatchObject({
      notes: "Bins out back",
      taskOccurrenceDate: "2027-04-12",
      taskSeriesContent: null,
      title: "Recycling",
    });
    expect(next?.dueAt?.toISOString()).toBe("2027-04-12T21:00:00.000Z");
  });

  it("carries a series edit forward and forgets the difference when the repeat stops", async () => {
    clock = new Date("2027-04-05T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({ recurrence: weekly, title: "Vacuum" }),
      as(),
    );
    const renamed = await edit(task, { applyTo: "series", title: "Vacuum upstairs" });
    expect(renamed.occurrenceEdited).toBe(false);
    await tasks.complete(task.id, {}, as());
    const [next] = await series(task.id);
    expect(next?.title).toBe("Vacuum upstairs");
    const nextTask = { id: next?.id as string, revision: 1 };
    const alone = await edit(nextTask, { title: "Vacuum the car" });
    expect(alone.occurrenceEdited).toBe(true);
    const stopped = await edit(alone, { recurrence: null });
    expect(stopped).toMatchObject({ occurrenceEdited: false, title: "Vacuum the car" });
  });

  it("counts from the new start when a repeat that was turned off is set again", async () => {
    clock = new Date("2027-04-05T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({
        dueAt: "2027-04-05T21:00:00.000Z",
        recurrence: weekly,
        timezone: NY,
        title: "Change the sheets",
      }),
      as(),
    );
    const stopped = await edit(task, { recurrence: null });
    clock = new Date("2027-05-10T15:00:00.000Z");
    const again = await edit(stopped, {
      dueAt: "2027-05-10T21:00:00.000Z",
      recurrence: { ...weekly, startsOn: "2027-05-10" },
    });
    expect(again.occurrenceDate).toBe("2027-05-10");
    await tasks.complete(task.id, {}, as());
    const [next, ...others] = await series(task.id);
    expect(others).toHaveLength(0);
    expect(next?.taskOccurrenceDate).toBe("2027-05-17");
    expect(next?.dueAt?.toISOString()).toBe("2027-05-17T21:00:00.000Z");

    // A later one leaves its old series, whose finished one already holds this date.
    await tasks.complete(next?.id as string, {}, as());
    const third = (await series(task.id))[1];
    const off = await edit({ id: third?.id as string, revision: 1 }, { recurrence: null });
    const restarted = await edit(off, { recurrence: { ...weekly, startsOn: "2027-05-17" } });
    expect(restarted).toMatchObject({ occurrenceDate: "2027-05-17", seriesId: third?.id });
  });

  it("skips one occurrence, adds the next once and undoes it", async () => {
    clock = new Date("2027-04-05T15:00:00.000Z");
    const task = await tasks.create(
      createTaskInputSchema.parse({ recurrence: weekly, title: "Mop" }),
      as(),
    );
    const skipped = await tasks.skip(task.id, { expectedRevision: task.revision }, as());
    expect(skipped.task).toMatchObject({
      lifecycle: "cancelled",
      recurrence: { skippedDates: ["2027-04-05"] },
    });
    expect(skipped.next).toMatchObject({ lifecycle: "open", occurrenceDate: "2027-04-12" });
    await expect(tasks.skip(task.id, {}, as())).rejects.toMatchObject({ code: "conflict" });

    // Undo removes the untouched next one and leaves its date free for another completion.
    const reopened = await tasks.reopen(task.id, { expectedRevision: skipped.task.revision }, as());
    expect(reopened).toMatchObject({ lifecycle: "open", recurrence: { skippedDates: [] } });
    expect(await series(task.id)).toHaveLength(0);
    await tasks.complete(task.id, {}, as());
    const [next] = await series(task.id);
    expect(next?.taskOccurrenceDate).toBe("2027-04-12");

    // Once someone has edited the next one, undoing the skip keeps it.
    const second = await tasks.skip(next?.id as string, {}, as());
    await edit(second.next as { id: string; revision: number }, { notes: "Use the new mop" });
    await tasks.reopen(second.task.id, {}, as());
    expect((await series(task.id)).map((row) => row.taskOccurrenceDate)).toEqual([
      "2027-04-12",
      "2027-04-19",
    ]);
    // Skipping again returns the one already there.
    const again = await tasks.skip(second.task.id, {}, as());
    expect(again.next).toMatchObject({ notes: "Use the new mop", occurrenceDate: "2027-04-19" });
    expect(await series(task.id)).toHaveLength(2);
  });

  it("skips the last occurrence without adding one and refuses a one-off", async () => {
    clock = new Date("2027-04-05T15:00:00.000Z");
    const last = await tasks.create(
      createTaskInputSchema.parse({
        recurrence: { ...weekly, endsOn: "2027-04-06" },
        title: "Last lesson",
      }),
      as(),
    );
    expect((await tasks.skip(last.id, {}, as())).next).toBeNull();
    const once = await tasks.create(createTaskInputSchema.parse({ title: "Once" }), as());
    await expect(tasks.skip(once.id, {}, as())).rejects.toMatchObject({
      code: "invalid_request",
    });
  });
});
