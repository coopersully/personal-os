import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import { knowledgeReceiptSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { hashToken } from "../security.js";
import type { Principal } from "../types.js";
import { createKnowledgeRecordService } from "./record-service.js";
import { createKnowledgeSearchService } from "./search-service.js";

describe("memory search words", () => {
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

  it("finds a person whose name is also a common English word", async () => {
    const userId = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId,
      tokenHash: hashToken(randomUUID()),
      expiresAt: new Date("2027-12-01T00:00:00Z"),
    });
    const owner: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    };
    const config = {
      db: database.db,
      now: () => new Date("2026-11-12T12:00:00Z"),
      encryptionKey: Buffer.alloc(32, 11).toString("base64"),
    };
    const records = createKnowledgeRecordService(config);
    const save = async (sentence: string) =>
      knowledgeReceiptSchema.parse(
        await records.create(owner, {
          mutationKey: randomUUID(),
          content: {
            kind: "fact",
            value: {
              subject: "owner",
              predicate: sentence,
              value: { type: "string", value: sentence },
            },
          },
          scope: { workspace: null },
          tags: ["people"],
          sensitivity: "standard",
          purposes: ["planning"],
          evidence: [{ type: "statement", wording: sentence }],
          relatedRecordIds: [],
        }),
      ).record.id;
    const will = await save("Will is my roommate");
    const dana = await save("Dana likes hiking");
    const find = async (text: string) =>
      (await createKnowledgeSearchService(config).search(owner, { text })).items.map(
        (item) => "id" in item && item.id,
      );
    expect(await find("Will")).toEqual([will]);
    // Common words around a real one still don't narrow or widen the search.
    expect(await find("who is the roommate")).toEqual([will]);
    expect(await find("hikes")).toEqual([dana]);
  });
});
