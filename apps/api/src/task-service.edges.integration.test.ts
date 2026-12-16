import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  createTaskListInputSchema,
  createTaskProjectInputSchema,
  taskListQuerySchema,
  updateTaskInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createSharingService } from "./sharing-service.js";
import { createTaskListService } from "./task-list-service.js";
import { createTaskProjectService } from "./task-project-service.js";
import { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

const instant = new Date("2026-12-10T15:00:00.000Z");

/** Task destinations and lifecycle guards that need an unusual account state to reach. */
describe.sequential("task service edges", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let tasks: ReturnType<typeof createTaskService>;
  let sharing: ReturnType<typeof createSharingService>;
  const ids: Record<"owner" | "member", string> = { member: "", owner: "" };
  const as = (who: keyof typeof ids) => ({
    principal: {
      actorId: ids[who],
      actorType: "user",
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      userId: ids[who],
    } satisfies Principal,
    requestId: "request",
  });
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const created = await database.db
      .insert(users)
      .values(
        (["owner", "member"] as const).map((name) => ({
          displayName: name,
          email: `${name}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        })),
      )
      .returning();
    ids.owner = created[0]?.id ?? "";
    ids.member = created[1]?.id ?? "";
    tasks = createTaskService({ db: database.db, movePreviewSecret: "secret", now: () => instant });
    sharing = createSharingService({ db: database.db, now: () => instant });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("refuses to plan today's Tasks for an unknown owner", async () => {
    await expect(
      tasks.list(crypto.randomUUID(), taskListQuerySchema.parse({ view: "today" })),
    ).rejects.toMatchObject({ code: "not_found", message: "The Task owner was not found." });
  });

  it("keeps a member's shared-Project Task in the Project's List", async () => {
    const [list] = await database.db
      .insert(taskLists)
      .values({ name: "Home", normalizedName: "home", userId: ids.owner })
      .returning();
    const [project] = await database.db
      .insert(taskProjects)
      .values({
        listId: list?.id ?? "",
        name: "Renovation",
        normalizedName: "renovation",
        userId: ids.owner,
      })
      .returning();
    if (!list || !project) throw new Error("Fixture project was not created");
    const link = await sharing.createInviteLink(project.id, as("owner"));
    await sharing.acceptInvite({ token: link.token }, as("member"));
    const [memberInbox] = await database.db
      .select({ id: taskLists.id })
      .from(taskLists)
      .where(and(eq(taskLists.userId, ids.member), eq(taskLists.kind, "inbox")));
    await expect(
      tasks.create(
        createTaskInputSchema.parse({
          listId: memberInbox?.id,
          projectId: project.id,
          title: "Paint",
        }),
        as("member"),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "A shared Project's Task stays in its List.",
    });
  });

  it("refuses a decision-confirmed update once the Task is no longer open", async () => {
    const task = await tasks.create(createTaskInputSchema.parse({ title: "Decide" }), as("owner"));
    const completed = await tasks.complete(task.id, {}, as("owner"));
    const confirm = vi.fn(async () => {});
    await expect(
      tasks.update(
        task.id,
        updateTaskInputSchema.parse({ expectedRevision: completed.revision, title: "Decided" }),
        as("owner"),
        confirm,
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "This task is no longer open." });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("reports a name clash rather than a replay when a new key reuses a List or Project name", async () => {
    const lists = createTaskListService({ db: database.db, now: () => instant });
    const projects = createTaskProjectService({
      db: database.db,
      movePreviewSecret: "secret",
      now: () => instant,
    });
    const list = await lists.create(
      createTaskListInputSchema.parse({ idempotencyKey: crypto.randomUUID(), name: "Errands" }),
      as("owner"),
    );
    await expect(
      lists.create(
        createTaskListInputSchema.parse({ idempotencyKey: crypto.randomUUID(), name: "errands" }),
        as("owner"),
      ),
    ).rejects.toMatchObject({ code: "conflict", details: { code: "task_list_name_conflict" } });
    await projects.create(
      createTaskProjectInputSchema.parse({
        idempotencyKey: crypto.randomUUID(),
        listId: list.id,
        name: "Groceries",
      }),
      as("owner"),
    );
    await expect(
      projects.create(
        createTaskProjectInputSchema.parse({
          idempotencyKey: crypto.randomUUID(),
          listId: list.id,
          name: "groceries",
        }),
        as("owner"),
      ),
    ).rejects.toMatchObject({ code: "conflict", details: { code: "task_project_name_conflict" } });
  });
});
