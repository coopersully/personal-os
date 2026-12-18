import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { createdAtCursorCondition, decodeCursor, encodeCursor } from "./pagination.js";

/** Two rows created within one millisecond: the cursor must not skip the second. */
describe.sequential("createdAt cursors keep microsecond order", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId = "";

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({ displayName: "Cursor", email: "cursor@example.com", passwordHash: "unused" })
      .returning();
    if (!user) throw new Error("Fixture user missing.");
    userId = user.id;
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function pageAll(table: typeof taskLists | typeof taskProjects, extra: SQL | undefined) {
    const ids: string[] = [];
    let cursor: string | null = null;
    for (;;) {
      const rows = await database.db
        .select({ createdAt: table.createdAt, id: table.id })
        .from(table)
        .where(
          and(
            extra,
            cursor ? createdAtCursorCondition(table, table, decodeCursor(cursor)) : undefined,
          ),
        )
        .orderBy(desc(table.createdAt), desc(table.id))
        .limit(2);
      const page = rows.slice(0, 1);
      ids.push(...page.map((row) => row.id));
      const last = page.at(-1);
      if (rows.length < 2 || !last) return ids;
      cursor = encodeCursor({ createdAt: last.createdAt, id: last.id });
    }
  }

  it("pages Lists and Projects without dropping a same-millisecond row", async () => {
    const lists = await database.db
      .insert(taskLists)
      .values(["A", "B", "C"].map((name) => ({ userId, name, normalizedName: name.toLowerCase() })))
      .returning();
    const stamps = [".123456", ".123455", ".123454"];
    for (const [index, list] of lists.entries())
      await database.db
        .update(taskLists)
        .set({ createdAt: sql`${`2026-12-11T15:00:00${stamps[index]}Z`}::timestamptz` })
        .where(eq(taskLists.id, list.id));
    expect(
      await pageAll(
        taskLists,
        inArray(
          taskLists.id,
          lists.map((list) => list.id),
        ),
      ),
    ).toEqual(lists.map((list) => list.id));

    const projects = await database.db
      .insert(taskProjects)
      .values(
        ["P", "Q"].map((name) => ({
          userId,
          listId: lists[0]?.id as string,
          name,
          normalizedName: name.toLowerCase(),
        })),
      )
      .returning();
    for (const [index, project] of projects.entries())
      await database.db
        .update(taskProjects)
        .set({ createdAt: sql`${`2026-12-11T15:00:00${stamps[index]}Z`}::timestamptz` })
        .where(eq(taskProjects.id, project.id));
    expect(await pageAll(taskProjects, eq(taskProjects.userId, userId))).toEqual(
      projects.map((project) => project.id),
    );
  });

  it("falls back to the cursor time when the anchor row is gone", async () => {
    const missing = crypto.randomUUID();
    const rows = await database.db
      .select({ id: taskLists.id })
      .from(taskLists)
      .where(
        and(
          eq(taskLists.userId, userId),
          sql`${taskLists.name} in ('A', 'B', 'C')`,
          createdAtCursorCondition(
            taskLists,
            taskLists,
            decodeCursor(
              encodeCursor({ createdAt: new Date("2030-01-01T00:00:00Z"), id: missing }),
            ),
          ),
        ),
      );
    expect(rows).toHaveLength(3);
  });
});
