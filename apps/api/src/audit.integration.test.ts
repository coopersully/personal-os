import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import { createAuditService } from "./audit.js";

describe.sequential("activity paging", { timeout: 30_000 }, () => {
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

  it("pages every event to the oldest, including same-millisecond events", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({ displayName: "Activity", email: "activity@example.com", passwordHash: "unused" })
      .returning();
    if (!owner) throw new Error("Owner missing.");
    const stamps = [".300000", ".200002", ".200001", ".100000"];
    const actions = ["task.created", "knowledge.saved", "reminder.created", "mail.updated"];
    for (const [index, action] of actions.entries())
      await database.db.insert(auditEvents).values({
        userId: owner.id,
        action,
        actorId: owner.id,
        actorType: "user",
        entityId: owner.id,
        entityType: "fixture",
        requestId: `r-${index}`,
        createdAt: sql`${`2026-12-16T10:00:00${stamps[index]}Z`}::timestamptz`,
      });
    const audit = createAuditService(database.db);
    const pageAll = async (actorType: "user" | "agent") => {
      const seen: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await audit.listPage({ actorType, userId: owner.id }, { cursor, limit: 1 });
        seen.push(...page.events.map((event) => event.action));
        if (!page.nextCursor) return seen;
        cursor = page.nextCursor;
      }
    };
    expect(await pageAll("user")).toEqual(actions);
    // Agents never see memory activity, on any page.
    expect(await pageAll("agent")).toEqual(
      actions.filter((action) => !action.startsWith("knowledge.")),
    );
    expect(await audit.list({ actorType: "user", userId: owner.id }, 2)).toHaveLength(2);
  });
});
