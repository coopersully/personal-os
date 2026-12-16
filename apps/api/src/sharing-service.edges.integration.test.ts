import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  friendships,
  migrateDatabase,
  projectInvites,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createSharingService } from "./sharing-service.js";
import type { Principal } from "./types.js";

const instant = new Date("2026-12-10T15:00:00.000Z");

/** Edges of sharing that the main scenario does not reach: closed Projects and stale invites. */
describe.sequential("sharing edges", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let sharing: ReturnType<typeof createSharingService>;
  const ids: Record<"owner" | "joiner" | "friend", string> = { friend: "", joiner: "", owner: "" };
  let listId = "";

  const as = (who: keyof typeof ids) => ({
    principal: {
      actorId: ids[who],
      actorType: "user",
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      userId: ids[who],
    } satisfies Principal,
    requestId: "request",
  });
  const pair = (a: string, b: string) =>
    a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a };
  const project = async (name: string) => {
    const [row] = await database.db
      .insert(taskProjects)
      .values({ listId, name, normalizedName: name.toLowerCase(), userId: ids.owner })
      .returning();
    if (!row) throw new Error("Fixture project was not created");
    return row.id;
  };
  const close = (projectId: string) =>
    database.db
      .update(taskProjects)
      .set({ completedAt: instant, lifecycle: "completed" })
      .where(eq(taskProjects.id, projectId));

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const created = await database.db
      .insert(users)
      .values(
        (["owner", "joiner", "friend"] as const).map((name) => ({
          displayName: name,
          email: `${name}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        })),
      )
      .returning();
    for (const user of created) ids[user.email.split("@")[0] as keyof typeof ids] = user.id;
    const [list] = await database.db
      .insert(taskLists)
      .values({ name: "Home", normalizedName: "home", userId: ids.owner })
      .returning();
    if (!list) throw new Error("Fixture list was not created");
    listId = list.id;
    await database.db
      .insert(friendships)
      .values({ ...pair(ids.owner, ids.friend), state: "active" });
    sharing = createSharingService({ db: database.db, now: () => instant });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("refuses to share a Project that is no longer open", async () => {
    const projectId = await project("Finished trip");
    await close(projectId);
    await expect(sharing.createInviteLink(projectId, as("owner"))).rejects.toMatchObject({
      code: "conflict",
      message: "Only an open Project can be shared.",
    });
    await expect(sharing.inviteFriend(projectId, ids.friend, as("owner"))).rejects.toMatchObject({
      code: "conflict",
      message: "Only an open Project can be shared.",
    });
  });

  it("stops an outstanding link once its Project closes and hides it once archived", async () => {
    const projectId = await project("Garden");
    const first = await sharing.createInviteLink(projectId, as("owner"));
    await sharing.acceptInvite({ token: first.token }, as("joiner"));
    expect((await sharing.listSharedProjects(ids.joiner)).map((shared) => shared.id)).toEqual([
      projectId,
    ]);
    const late = await sharing.createInviteLink(projectId, as("owner"));
    await close(projectId);
    await expect(sharing.acceptInvite({ token: late.token }, as("friend"))).rejects.toMatchObject({
      code: "not_found",
      message: "This Project is no longer shared.",
    });
    await database.db
      .update(taskProjects)
      .set({ archivedAt: instant, availability: "archived" })
      .where(eq(taskProjects.id, projectId));
    expect(await sharing.listSharedProjects(ids.joiner)).toEqual([]);
  });

  it("treats a second link as a no-op for someone already in the Project", async () => {
    const projectId = await project("Kitchen");
    const first = await sharing.createInviteLink(projectId, as("owner"));
    await sharing.acceptInvite({ token: first.token }, as("joiner"));
    const second = await sharing.createInviteLink(projectId, as("owner"));
    const again = await sharing.acceptInvite({ token: second.token }, as("joiner"));
    expect(again.members.map((member) => member.userId)).toEqual([ids.owner, ids.joiner]);
    const [unused] = await database.db
      .select({ usedCount: projectInvites.usedCount })
      .from(projectInvites)
      .where(eq(projectInvites.id, second.id));
    expect(unused?.usedCount).toBe(0);
  });

  it("reports an unknown invite id as unavailable", async () => {
    await expect(
      sharing.acceptInvite({ inviteId: crypto.randomUUID() }, as("friend")),
    ).rejects.toMatchObject({ code: "not_found", details: { code: "invite_unavailable" } });
  });

  it("hides pending invites to Projects the person joined or whose owner they blocked", async () => {
    const joinedProject = await project("Attic");
    const direct = await sharing.inviteFriend(joinedProject, ids.friend, as("owner"));
    const link = await sharing.createInviteLink(joinedProject, as("owner"));
    await sharing.acceptInvite({ token: link.token }, as("friend"));
    const blockedProject = await project("Basement");
    await sharing.inviteFriend(blockedProject, ids.friend, as("owner"));
    expect(direct.projectId).toBe(joinedProject);
    await database.db
      .update(friendships)
      .set({ blockedByUserId: ids.friend, state: "blocked" })
      .where(
        and(
          eq(friendships.userLowId, pair(ids.owner, ids.friend).userLowId),
          eq(friendships.userHighId, pair(ids.owner, ids.friend).userHighId),
        ),
      );
    expect(await sharing.listPendingInvites(ids.friend)).toEqual([]);
  });

  it("does not assign a Task outside a Project or block an unknown person", async () => {
    const [task] = await database.db
      .insert(reminders)
      .values({
        kind: "task",
        taskLifecycle: "open",
        taskListId: listId,
        taskRevision: 1,
        title: "Loose task",
        userId: ids.owner,
      })
      .returning();
    if (!task) throw new Error("Fixture task was not created");
    await expect(
      sharing.assignTask(task.id, { assigneeUserId: ids.joiner }, as("owner")),
    ).rejects.toMatchObject({ code: "not_found", message: "The Task was not found." });
    await expect(sharing.block(crypto.randomUUID(), as("owner"))).rejects.toMatchObject({
      code: "not_found",
      message: "That person was not found.",
    });
  });
});
