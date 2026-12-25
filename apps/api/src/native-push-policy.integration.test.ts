import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  nativePushDeliveries,
  notificationPreferences,
  sessions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { defaultNotificationPreferences } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createNativePushService, enqueueNativePushEvent } from "./native-push-service.js";
import type { NativePushProviderResult, NativePushTransport } from "./native-push-transport.js";
import type { Principal } from "./types.js";

describe.sequential("native push alert policy", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  // An afternoon outside quiet hours and the morning briefing window for a UTC account.
  const baseline = new Date(new Date().setUTCHours(14, 0, 0, 0));
  let clock = baseline;
  const transport = vi.fn(
    async (_input: Parameters<NativePushTransport>[0]) => "accepted" as NativePushProviderResult,
  );
  const service = () =>
    createNativePushService({
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey: Buffer.alloc(32, 9).toString("base64"),
      config: {
        enabled: true,
        teamId: "TESTTEAM00",
        keyId: "TESTKEY000",
        privateKey: "unused",
        topic: "app.personal-os.mobile",
        environment: "production",
      },
      transport,
      now: () => clock,
    });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    await database.db.delete(users);
    transport.mockClear();
    clock = baseline;
  });

  async function owner() {
    const id = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id,
      email: `${id}@example.com`,
      displayName: "Push",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId: id,
      tokenHash: randomUUID(),
      expiresAt: new Date(baseline.getTime() + 7 * 86_400_000),
    });
    const principal: Principal = {
      userId: id,
      actorId: id,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    };
    await service().register(principal, {
      installationId: randomUUID(),
      token: "ab".repeat(32),
      environment: "production",
      financeEnabled: true,
      mailEnabled: true,
    });
    return principal;
  }
  async function blockedRun(principal: Principal) {
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: principal.userId,
        domain: "finances",
        status: "blocked",
        scope: { type: "all_outstanding" },
        rulebookVersion: "1",
      })
      .returning();
    if (!run) throw new Error("missing run");
    return run;
  }
  const outcomes = async () =>
    (await database.db.select().from(nativePushDeliveries)).map((row) => row.outcomeCode);

  it("keeps Finance alerts off while notifications are off for the account", async () => {
    const principal = await owner();
    const preferences = { ...defaultNotificationPreferences };
    await database.db.insert(notificationPreferences).values([
      {
        userId: principal.userId,
        scope: "finances",
        revision: 1,
        preferences: { ...preferences, reminderDays: 3 },
      },
      {
        userId: principal.userId,
        scope: "global",
        revision: 1,
        preferences: { ...preferences, enabled: false },
      },
    ]);
    const run = await blockedRun(principal);
    await database.db.transaction((tx) =>
      enqueueNativePushEvent(tx, {
        userId: principal.userId,
        sourceId: run.id,
        sourceType: "maintenance_run",
        kind: "attention",
        sourceRevision: "blocked",
        createdAt: clock,
      }),
    );
    await service().dispatch();
    expect(transport).not.toHaveBeenCalled();
    expect(await outcomes()).toEqual(["preferences_disabled"]);
  });
});
