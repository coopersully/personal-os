import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createReminderInputSchema,
  upsertReminderAttentionItemInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createReminderService } from "./reminder-service.js";
import type { Principal } from "./types.js";

describe.sequential("reminder revisions", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let service: ReturnType<typeof createReminderService>;
  let clock = new Date("2026-12-10T15:00:00.000Z");
  let userId = "";
  const context = () => ({
    policy: "approve_each" as const,
    principal: {
      actorId: userId,
      actorType: "user",
      scopes: new Set<AccessScope>(["reminders:read", "reminders:write"]),
      userId,
    } satisfies Principal,
    requestId: "reminder-test",
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Reminders",
        email: "reminders@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
    service = createReminderService({ db: database.db, now: () => clock });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("stamps a later mutation with the current time and reports a deleted revision as a conflict", async () => {
    clock = new Date("2026-12-10T15:00:00.000Z");
    const created = await service.create(
      createReminderInputSchema.parse({ title: "Call the landlord" }),
      context(),
    );
    clock = new Date("2030-01-01T00:00:00.000Z");
    const deleted = await service.delete(created.id, context(), created.updatedAt);
    expect(deleted.updatedAt).toBe("2030-01-01T00:00:00.000Z");
    await expect(
      service.complete(created.id, true, context(), created.updatedAt),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { currentUpdatedAt: "2030-01-01T00:00:00.000Z" },
    });
  });

  it("keeps an unknown reminder not found even with an expected revision", async () => {
    await expect(
      service.complete(crypto.randomUUID(), true, context(), "2026-12-10T15:00:00.000Z"),
    ).rejects.toMatchObject({ code: "not_found", message: "The reminder was not found." });
    await expect(
      service.upsertAttentionItem(
        crypto.randomUUID(),
        upsertReminderAttentionItemInputSchema.parse({ summary: "Follow up", title: "Follow up" }),
        context(),
      ),
    ).rejects.toMatchObject({ code: "not_found", message: "The reminder was not found." });
  });
});
