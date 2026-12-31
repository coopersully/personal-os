import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import {
  accessTokens,
  createDatabaseClient,
  migrateDatabase,
  oauthClients,
  oauthRefreshTokens,
  users,
} from "./index.js";

const migrations = resolve("packages/database/migrations");

describe("the separate texting sign-in across migration 0305", () => {
  let container: StartedPostgreSqlContainer;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  }, 120_000);
  afterAll(() => container?.stop());

  it("ends sign-ins to the removed address and leaves the ordinary ones", async () => {
    const { db, ...client } = createDatabaseClient(container.getConnectionUri());
    try {
      await migrateDatabase(db, migrations);
      const userId = crypto.randomUUID();
      await db
        .insert(users)
        .values({ id: userId, displayName: "Owner", email: "o@example.com", passwordHash: "x" });
      await db.insert(oauthClients).values({ id: "claude", name: "Claude", redirectUris: [] });
      const audiences = [
        "https://mcp.example.com/mcp",
        "https://mcp.example.com/mcp/texting",
        null,
      ];
      for (const audience of audiences) {
        const id = crypto.randomUUID();
        await db.insert(accessTokens).values({
          id,
          userId,
          audience,
          name: "Claude",
          clientId: "claude",
          tokenHash: id,
          scopes: ["texting:read"],
        });
        await db.insert(oauthRefreshTokens).values({
          accessTokenId: id,
          clientId: "claude",
          userId,
          tokenHash: id,
          expiresAt: new Date("2027-12-31T00:00:00Z"),
        });
      }
      const statements = await readFile(`${migrations}/0305_end_texting_connector.sql`, "utf8");
      await db.execute(sql.raw(statements));
      const ended = Object.fromEntries(
        (await db.select().from(accessTokens)).map((row) => [row.audience, row.revokedAt !== null]),
      );
      expect(ended).toEqual({
        [String(audiences[0])]: false,
        [String(audiences[1])]: true,
        null: false,
      });
      const replaced = (await db.select().from(oauthRefreshTokens)).filter((row) => row.replacedAt);
      expect(replaced).toHaveLength(1);
    } finally {
      await client.close();
    }
  });
});
