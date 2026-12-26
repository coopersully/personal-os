import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  textMessages,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { asc, eq } from "drizzle-orm";
import { createLocalManagerDemo } from "./local-manager-demo.js";

const owner = "f1000000-0000-4000-8000-000000000001";

describe.sequential("local manager demo Mail messages", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const encryptionKey = Buffer.alloc(32, 7).toString("base64");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("is unavailable until the seeded demo account exists", async () => {
    const demo = createLocalManagerDemo(database.db, encryptionKey, () => new Date());
    expect(await demo.available(owner)).toBe(false);
  });

  it("tags a Mail-workspace message and its queued reply with the Mail workspace", async () => {
    await database.db.insert(users).values({
      id: owner,
      email: "demo+full@nohmi.test",
      displayName: "Local demo",
      passwordHash: "unused",
    });
    const demo = createLocalManagerDemo(
      database.db,
      encryptionKey,
      () => new Date("2026-11-27T15:00:00Z"),
    );
    expect(await demo.available(owner)).toBe(true);
    const id = crypto.randomUUID();
    await demo.post(owner, id, "What needs a reply today?", false, "mail");
    const rows = await database.db
      .select({
        body: textMessages.body,
        direction: textMessages.direction,
        workspaces: textMessages.workspaces,
      })
      .from(textMessages)
      .where(eq(textMessages.userId, owner))
      .orderBy(asc(textMessages.occurredAt), asc(textMessages.direction));
    expect(rows.filter((row) => row.body === "What needs a reply today?")).toEqual([
      { body: "What needs a reply today?", direction: "inbound", workspaces: ["mail"] },
    ]);
    expect(rows.filter((row) => row.direction === "outbound" && row.body === "")).toEqual([
      { body: "", direction: "outbound", workspaces: ["mail"] },
    ]);
  });
});
