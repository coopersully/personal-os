import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createAgentAccountService } from "./agent-account-service.js";
import type { Principal } from "./types.js";

const instant = new Date("2026-10-24T15:00:00Z");

describe.sequential("agent account directory", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const service = () => createAgentAccountService({ db: database.db, now: () => instant });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function owner(): Promise<Principal> {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
    });
    return { userId, actorId: userId, actorType: "user", scopes: new Set() };
  }

  it("folds a connection's tokens into one entry with the live label and latest use", async () => {
    const human = await owner();
    const connectionId = randomUUID();
    const token = (name: string, lastUsedAt: Date | null, revokedAt: Date | null) => ({
      authorizationConnectionId: connectionId,
      lastUsedAt,
      name,
      revokedAt,
      scopes: ["mail:read" as const],
      tokenHash: randomUUID(),
      userId: human.userId,
    });
    await database.db
      .insert(accessTokens)
      .values(token("Live host", new Date("2026-10-24T10:00:00Z"), null));
    await database.db
      .insert(accessTokens)
      .values(token("Older host", new Date("2026-10-24T12:00:00Z"), instant));
    await database.db.insert(accessTokens).values(token("Never used", null, instant));

    const directory = await service().list(human);
    expect(directory.connections).toEqual([
      {
        id: connectionId,
        label: "Live host",
        agentAccountId: null,
        active: true,
        scopes: ["mail:read"],
        lastUsedAt: "2026-10-24T12:00:00.000Z",
      },
    ]);
  });

  it("links a connection to a new account that inherits its platform or starts unknown", async () => {
    const human = await owner();
    const connectionId = randomUUID();
    await database.db.insert(accessTokens).values({
      authorizationConnectionId: connectionId,
      name: "Host",
      scopes: ["mail:read"],
      tokenHash: randomUUID(),
      userId: human.userId,
    });
    const first = await service().link(human, connectionId, { agentAccountId: null });
    expect(first.platform).toBe("unknown");
    await service().update(human, first.id, { platform: "codex" });
    const second = await service().link(human, connectionId, { agentAccountId: null });
    expect(second.id).not.toBe(first.id);
    expect(second.platform).toBe("codex");
  });
});
