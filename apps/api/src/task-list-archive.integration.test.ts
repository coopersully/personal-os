import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  reminders,
  taskProjects,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  createTaskListInputSchema,
  createTaskProjectInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createTaskListService } from "./task-list-service.js";
import { createTaskProjectService } from "./task-project-service.js";
import { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

const instant = new Date("2026-12-10T15:00:00.000Z");

/** Archiving a List whose Projects also hold finished, trashed or set-aside work. */
describe.sequential("archiving a task List", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let lists: ReturnType<typeof createTaskListService>;
  let projects: ReturnType<typeof createTaskProjectService>;
  let tasks: ReturnType<typeof createTaskService>;
  let owner = "";
  const as = () => ({
    principal: {
      actorId: owner,
      actorType: "user",
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      userId: owner,
    } satisfies Principal,
    requestId: "request",
  });
  const list = (name: string) => lists.create(createTaskListInputSchema.parse({ name }), as());
  const project = (listId: string, name: string) =>
    projects.create(createTaskProjectInputSchema.parse({ listId, name }), as());
  const task = (title: string, place: { listId: string; projectId?: string }) =>
    tasks.create(createTaskInputSchema.parse({ title, ...place }), as());
  const placeOf = async (id: string) =>
    (
      await database.db
        .select({ listId: reminders.taskListId, projectId: reminders.taskProjectId })
        .from(reminders)
        .where(eq(reminders.id, id))
    )[0];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [created] = await database.db
      .insert(users)
      .values({
        displayName: "owner",
        email: "owner@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    owner = created?.id ?? "";
    const options = { db: database.db, movePreviewSecret: "secret", now: () => instant };
    lists = createTaskListService(options);
    projects = createTaskProjectService(options);
    tasks = createTaskService(options);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("moves an open Project together with its finished and trashed Tasks", async () => {
    const source = await list("Home");
    const destination = await list("Someday");
    const renovation = await project(source.id, "Renovation");
    const place = { listId: source.id, projectId: renovation.id };
    const open = await task("Paint", place);
    const done = await task("Buy paint", place);
    await tasks.complete(done.id, {}, as());
    const trashed = await task("Sand", place);
    await tasks.trash(trashed.id, {}, as());
    const loose = await task("Old chore", { listId: source.id });
    await tasks.complete(loose.id, {}, as());

    const archived = await lists.archive(
      source.id,
      { destinationListId: destination.id, resolution: "move_active_contents" },
      as(),
    );
    expect(archived.availability).toBe("archived");
    const moved = { listId: destination.id, projectId: renovation.id };
    expect(await placeOf(open.id)).toEqual(moved);
    expect(await placeOf(done.id)).toEqual(moved);
    expect(await placeOf(trashed.id)).toEqual(moved);
    // Finished work outside a Project stays with the archived List.
    expect(await placeOf(loose.id)).toEqual({ listId: source.id, projectId: null });
  });

  it("leaves an archived or cancelled Project and its Tasks in the archived List", async () => {
    const source = await list("Work");
    const destination = await list("Next year");
    const shelved = await project(source.id, "Shelved");
    const dropped = await project(source.id, "Dropped");
    const inShelved = await task("Draft", { listId: source.id, projectId: shelved.id });
    const inDropped = await task("Call", { listId: source.id, projectId: dropped.id });
    const loose = await task("Email", { listId: source.id });
    await projects.archive(shelved.id, {}, as());
    await projects.cancel(dropped.id, {}, as());

    await expect(lists.archive(source.id, {}, as())).rejects.toMatchObject({
      details: { openContentCounts: { projects: 0, tasks: 1 } },
    });
    await lists.archive(
      source.id,
      { destinationListId: destination.id, resolution: "move_active_contents" },
      as(),
    );
    expect(await placeOf(loose.id)).toEqual({ listId: destination.id, projectId: null });
    expect(await placeOf(inShelved.id)).toEqual({ listId: source.id, projectId: shelved.id });
    expect(await placeOf(inDropped.id)).toEqual({ listId: source.id, projectId: dropped.id });
    expect(
      await database.db
        .select({ listId: taskProjects.listId })
        .from(taskProjects)
        .where(eq(taskProjects.id, shelved.id)),
    ).toEqual([{ listId: source.id }]);
  });
});
