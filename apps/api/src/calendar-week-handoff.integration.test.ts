import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  reminders,
  taskLists,
  users,
  workspaceScheduleProposals,
} from "@personal-os/database";
import type { ScheduleProposal } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { readCalendarWeek } from "./calendar-week-handoff.js";

type Sources = Parameters<typeof readCalendarWeek>[2];
type Batch = NonNullable<Awaited<ReturnType<ReturnType<Sources["tasks"]>["weekPicks"]>>>;
const at = (minutes: number) => new Date(Date.parse("2026-03-02T13:00:00Z") + minutes * 60_000);
const zone = "America/New_York";
const weekOf = "2026-03-02";

describe("Calendar weekly read handoff", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture() {
    const { db } = database;
    const userId = randomUUID();
    const email = `${userId}@example.com`;
    const calendarId = randomUUID();
    const accountId = randomUUID();
    const taskId = randomUUID();
    const listId = randomUUID();
    await db.insert(users).values({
      id: userId,
      email,
      displayName: "Owner",
      passwordHash: "unused",
      planningTimezone: zone,
    });
    await db
      .insert(calendarAccounts)
      .values({ id: accountId, userId, provider: "local", label: "Local", email });
    await db.insert(calendars).values({
      id: calendarId,
      userId,
      accountId,
      provider: "local",
      timezone: zone,
      name: "Private",
      isSelected: false,
    });
    await db
      .insert(taskLists)
      .values({ id: listId, userId, name: "Tasks", normalizedName: "tasks" });
    await db.insert(reminders).values({
      id: taskId,
      userId,
      kind: "task",
      taskListId: listId,
      title: "Private task",
      taskRevision: 2,
      taskLifecycle: "open",
      estimateMinutes: 45,
      dueAt: at(120),
    });
    const request: Parameters<typeof readCalendarWeek>[1] = {
      expectedPolicyRevision: "policy-1",
      userId,
      weekOf,
      zone,
      now: new Date("2026-03-01T21:00:00Z"),
      scopes: new Set(["tasks:read", "calendar:read"]),
      optedIn: true,
      skippedWeeks: [],
    };
    const batch: Batch = {
      weekOf,
      pickId: randomUUID(),
      pickRevision: 1,
      pickedAt: "2026-03-01T20:55:00Z",
      pickedBy: null,
      picks: [
        {
          taskId,
          taskRevision: 2,
          readinessRevision: 3,
          priority: "medium",
          title: "Private task",
          reason: "Due",
          dueAt: at(120).toISOString(),
          scheduledAt: null,
          estimateMinutes: 45,
        },
      ],
    };
    const limits = {
      userId,
      weekOf,
      revision: "policy-1",
      enabled: true,
      skipped: false,
      zone,
      ownerWindows: [{ from: at(0), to: at(240) }],
      remainingTaskSlots: 2,
    };
    const sources: Sources = {
      tasks: () => ({
        weekPicks: async (owner, week) => {
          expect([owner, week]).toEqual([userId, weekOf]);
          return batch;
        },
      }),
      policy: async (tx, range) => {
        expect([range.userId, range.weekOf]).toEqual([userId, weekOf]);
        const result = await tx.execute(
          sql`SELECT current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS level`,
        );
        expect(result.rows[0]).toMatchObject({ ro: "on", level: "repeatable read" });
        return limits;
      },
    };
    const event = {
      userId,
      calendarId,
      provider: "local" as const,
      title: "Hidden",
      timezone: zone,
      startsAt: at(30),
      endsAt: at(60),
    };
    return { request, batch, sources, event, taskId, limits, userId, listId };
  }

  it("checks the latest owner policy before constructing a Tasks reader", async () => {
    const { db } = database;
    const { request, sources, limits } = await fixture();
    const tasks = vi.spyOn(sources, "tasks");
    const original = sources.policy;
    for (const [changed, status] of [
      [{ enabled: false }, "skipped"],
      [{ skipped: true }, "skipped"],
      [{ userId: randomUUID() }, "stale"],
      [{ weekOf: "2026-02-23" }, "stale"],
      [{ zone: "UTC" }, "stale"],
      [{ revision: "policy-2" }, "stale"],
      [{ revision: "" }, "stale"],
      [{ remainingTaskSlots: -1 }, "stale"],
    ] as const) {
      sources.policy = async (tx, range) => {
        await original(tx, range);
        return { ...limits, ...changed };
      };
      expect(await readCalendarWeek(db, request, sources)).toEqual({ status });
    }
    sources.policy = async () => ({ ...limits, ownerWindows: [{ from: at(60), to: at(0) }] });
    expect(await readCalendarWeek(db, request, sources)).toEqual({ status: "stale" });
    sources.policy = async () => null;
    expect(await readCalendarWeek(db, request, sources)).toEqual({ status: "waiting" });
    expect(tasks).not.toHaveBeenCalled();
  });

  it("refreshes stale picks, protects gaps and deadlines and rejects a revoked candidate", async () => {
    const { db } = database;
    const { request, batch, sources, event, taskId } = await fixture();
    batch.weekOf = "2026-02-23";
    expect(await readCalendarWeek(db, request, sources)).toEqual({ status: "stale" });
    batch.weekOf = weekOf;
    await db.insert(calendarEvents).values(event);
    const preview = await readCalendarWeek(db, request, sources);
    expect(preview).toMatchObject({
      status: "ready",
      candidates: [{ taskId, from: at(60), to: at(105) }],
    });
    if (preview.status !== "ready") throw new Error("missing preview");
    expect(JSON.stringify(preview)).not.toMatch(/Private task|Hidden/);
    const pick = batch.picks[0];
    if (!pick) throw new Error("missing pick");
    pick.dueAt = at(104).toISOString();
    expect(await readCalendarWeek(db, request, sources)).toMatchObject({
      candidates: [],
      missing: [{ taskId, reason: "no_window" }],
    });
    pick.readinessRevision = null;
    expect(await readCalendarWeek(db, { ...request, expectedPick: preview }, sources)).toEqual({
      status: "stale",
    });
    batch.picks = [];
    expect(await readCalendarWeek(db, { ...request, expectedPick: preview }, sources)).toEqual({
      status: "stale",
    });
  });

  it("charges only this owner's live managed hold and invalidates changed reservations", async () => {
    const { db } = database;
    const { request, sources, event, limits } = await fixture();
    const other = await fixture();
    const raw = { nohmiTaskHold: { taskId: randomUUID(), proposalId: randomUUID() } };
    await db
      .insert(calendarEvents)
      .values({ ...other.event, startsAt: at(0), endsAt: at(120), raw });
    const preview = await readCalendarWeek(db, request, sources);
    expect(preview).toMatchObject({ candidates: [{ from: at(0), to: at(45) }] });
    if (preview.status !== "ready") throw new Error("missing preview");
    await db.insert(calendarEvents).values({ ...event, startsAt: at(0), endsAt: at(90), raw });
    expect(await readCalendarWeek(db, { ...request, expectedCapacity: preview }, sources)).toEqual({
      status: "stale",
    });
    // Four hours allow two hours of planning. The 90-minute hold leaves only 30.
    expect(await readCalendarWeek(db, request, sources)).toMatchObject({
      candidates: [],
      missing: [{ reason: "capacity" }],
    });
    limits.enabled = false;
    expect(await readCalendarWeek(db, request, sources)).toEqual({ status: "skipped" });
  });

  it("binds waiting choices to M3 revisions and refuses an unknown duration", async () => {
    const { db } = database;
    const { request, sources, taskId, userId, batch, event } = await fixture();
    const card: ScheduleProposal & { decisionRevision: string } = {
      id: randomUUID(),
      sourceId: taskId,
      workspace: "tasks",
      expectedSourceRevision: "2",
      scheduledAt: at(0).toISOString(),
      reason: "Due",
      title: "Private task",
      previousAt: null,
      endsAt: null,
      timezone: zone,
      status: "pending",
      decisionRevision: "1",
    };
    await db
      .insert(workspaceScheduleProposals)
      .values({ userId, id: card.id, workspace: "tasks", sourceId: taskId, proposal: card });
    const preview = await readCalendarWeek(db, request, sources);
    expect(preview).toMatchObject({ status: "ready", candidates: [], missing: [] });
    if (preview.status !== "ready") throw new Error("missing preview");
    card.decisionRevision = "2";
    await db
      .update(workspaceScheduleProposals)
      .set({ proposal: card })
      .where(eq(workspaceScheduleProposals.id, card.id));
    expect(await readCalendarWeek(db, { ...request, expectedCapacity: preview }, sources)).toEqual({
      status: "stale",
    });
    const holdId = randomUUID();
    await db.insert(calendarEvents).values({
      ...event,
      id: holdId,
      startsAt: at(44),
      endsAt: at(90),
      raw: { nohmiTaskHold: { taskId: randomUUID(), proposalId: randomUUID() } },
    });
    expect(await readCalendarWeek(db, request, sources)).toEqual({ status: "stale" });
    await db
      .update(calendarEvents)
      .set({ startsAt: at(45) })
      .where(eq(calendarEvents.id, holdId));
    expect(await readCalendarWeek(db, request, sources)).toMatchObject({
      status: "ready",
      candidates: [],
    });
    batch.picks = [];
    expect(await readCalendarWeek(db, request, sources)).toEqual({ status: "waiting" });
  });
});
