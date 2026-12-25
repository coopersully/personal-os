import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  type Task,
  taskListQuerySchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

const NY = "America/New_York";

/** The Today and Upcoming views agents read must hold the same Tasks the app shows there. */
describe.sequential("task views and work days", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let tasks: ReturnType<typeof createTaskService>;
  let owner = "";
  // 11 AM in New York on September 2.
  const clock = new Date("2026-09-02T15:00:00.000Z");
  const as = () => ({
    principal: {
      actorId: owner,
      actorType: "user",
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      userId: owner,
    } satisfies Principal,
    requestId: "request",
  });
  const create = (title: string, values: object = {}) =>
    tasks.create(createTaskInputSchema.parse({ title, ...values }), as());
  /** Reads a view one Task at a time, so every row also has to survive its cursor. */
  async function titles(view: "today" | "upcoming") {
    const items: Task[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof tasks.list>> = await tasks.list(
        owner,
        taskListQuerySchema.parse({ limit: 1, view, ...(cursor ? { cursor } : {}) }),
      );
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && items.length < 20);
    return items.map((task) => task.title);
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

  it("lists a Task on Today from its work day on and on Upcoming before it", async () => {
    await create("Due tonight", { dueAt: "2026-09-03T01:00:00.000Z", timezone: NY });
    await create("Overdue", { dueAt: "2026-09-01T16:00:00.000Z", timezone: NY });
    await create("Reserved", { scheduledAt: "2026-09-02T18:00:00.000Z", timezone: NY });
    await create("Work today", { workDay: "2026-09-02" });
    await create("Rolled over, due Friday", {
      dueAt: "2026-09-04T21:00:00.000Z",
      timezone: NY,
      workDay: "2026-08-30",
    });
    await create("Work Thursday", { workDay: "2026-09-03" });
    await create("Due Thursday at 9", { dueAt: "2026-09-03T13:00:00.000Z", timezone: NY });
    await create("Someday");

    const today = await titles("today");
    expect(today.slice(0, 2)).toEqual(["Overdue", "Reserved"]);
    expect(today.slice(2, 4).sort()).toEqual(["Rolled over, due Friday", "Work today"]);
    expect(today.slice(4)).toEqual(["Due tonight"]);
    // The work day starts the day in the person's zone, ahead of that day's deadlines.
    expect(await titles("upcoming")).toEqual([
      "Work Thursday",
      "Due Thursday at 9",
      "Rolled over, due Friday",
    ]);
  });
});
