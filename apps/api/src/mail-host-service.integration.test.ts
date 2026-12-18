import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  automationHostSchedules,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { managedMailHostScopes, type RegisterManagedMailHostInput } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createManagedMailHostService } from "./mail-host-service.js";
import type { Principal } from "./types.js";

describe.sequential("managed Mail host authority", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let hosts: ReturnType<typeof createManagedMailHostService>;
  let userId: string;
  const now = new Date("2026-07-01T12:00:00.000Z");
  const input: RegisterManagedMailHostInput = {
    hostSurface: "claude_code_routine",
    hostAutomationId: "trig_mail_fixture",
    trigger: { type: "scheduled", localTimes: ["09:00"], timeZone: "UTC" },
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        email: `${randomUUID()}@example.test`,
        displayName: "Mail host owner",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("User fixture was not created.");
    userId = user.id;
    hosts = createManagedMailHostService(database.db, () => now);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  const owner = (): Principal => ({
    userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(managedMailHostScopes),
  });
  const agent = (authorizationConnectionId?: string): Principal => ({
    userId,
    actorId: randomUUID(),
    actorType: "agent",
    scopes: new Set(managedMailHostScopes),
    ...(authorizationConnectionId ? { authorizationConnectionId } : {}),
  });

  it("registers a host only from a live connected agent grant", async () => {
    await expect(hosts.register(owner(), input, "owner-register")).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(hosts.register(agent(randomUUID()), input, "revoked")).rejects.toMatchObject({
      code: "forbidden",
      message: "The Mail connection is no longer authorized.",
    });
    expect(await database.db.select().from(automationHostSchedules)).toEqual([]);
  });

  it("gives an unconnected agent install instructions without listing schedules", async () => {
    const setup = await hosts.setup(agent());
    expect(setup.schedules).toEqual([]);
    expect(setup.bootstrap).toBeTruthy();
    await expect(hosts.setup(owner())).resolves.toMatchObject({ schedules: [] });
  });

  it("lets only the owner disconnect an existing Mail agent", async () => {
    await expect(hosts.cancel(agent(randomUUID()), randomUUID(), 1, "agent")).rejects.toMatchObject(
      { code: "forbidden" },
    );
    await expect(hosts.cancel(owner(), randomUUID(), 1, "owner")).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
