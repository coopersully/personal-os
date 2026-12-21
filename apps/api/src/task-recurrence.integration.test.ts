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
import { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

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
});
