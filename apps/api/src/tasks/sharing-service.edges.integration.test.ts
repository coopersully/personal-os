import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  friendships,
  migrateDatabase,
  projectInvites,
  projectMembers,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createTaskListService } from "./list-service.js";
import { createSharingService } from "./sharing-service.js";

const instant = new Date("2026-12-10T15:00:00.000Z");

/** Edges of sharing that the main scenario does not reach: closed Projects and stale invites. */
describe.sequential("sharing edges", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let sharing: ReturnType<typeof createSharingService>;
  const ids = { friend: "", joiner: "", owner: "", visitor: "" };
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
  const project = async (name: string, parentId = listId) => {
    const [row] = await database.db
      .insert(taskProjects)
      .values({ listId: parentId, name, normalizedName: name.toLowerCase(), userId: ids.owner })
      .returning();
    if (!row) throw new Error("Fixture project was not created");
    return row.id;
  };
  const close = (projectId: string) =>
    database.db
      .update(taskProjects)
      .set({ completedAt: instant, lifecycle: "completed" })
      .where(eq(taskProjects.id, projectId));

  // Wait for actual database contention before changing the clock or committing a block.
  const waitForLock = (table: string, count = 1) =>
    vi.waitFor(
      async () => {
        const waiting = await database.pool.query(
          `SELECT pid FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE $1`,
          [`%"${table}"%`],
        );
        expect(waiting.rowCount).toBe(count);
      },
      { timeout: 10_000 },
    );

  const unavailableJoin = [
    { status: "rejected", reason: { details: { code: "invite_unavailable" } } },
  ];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const created = await database.db
      .insert(users)
      .values(
        Object.keys(ids).map((name) => ({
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
    await sharing.inviteFriend(projectId, ids.friend, as("owner"));
    await close(projectId);
    await expect(sharing.previewInvite(late.token, ids.friend)).rejects.toMatchObject({
      code: "not_found",
      details: { code: "invite_unavailable" },
      message: "This Project is no longer shared.",
    });
    expect(await sharing.listPendingInvites(ids.friend)).toEqual([]);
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
    await sharing.removeFriend(ids.owner, as("joiner"));
    const again = await sharing.acceptInvite({ token: second.token }, as("joiner"));
    expect(again.members.map((member) => member.userId)).toEqual([ids.owner, ids.joiner]);
    const [unused] = await database.db
      .select({ usedCount: projectInvites.usedCount })
      .from(projectInvites)
      .where(eq(projectInvites.id, second.id));
    expect(unused?.usedCount).toBe(0);
    expect((await sharing.listFriends(ids.joiner)).friends).toEqual([]);
  });

  it("omits archived Projects without hiding other pending invites", async () => {
    const archived = await project("Old plans");
    const link = await sharing.createInviteLink(archived, as("owner"));
    await sharing.inviteFriend(archived, ids.friend, as("owner"));
    const current = await sharing.inviteFriend(await project("New plans"), ids.friend, as("owner"));
    await database.db
      .update(taskProjects)
      .set({ archivedAt: instant, availability: "archived" })
      .where(eq(taskProjects.id, archived));
    await expect(sharing.previewInvite(link.token, ids.friend)).rejects.toMatchObject({
      code: "not_found",
      details: { code: "invite_unavailable" },
      message: "This Project is no longer shared.",
    });
    expect(await sharing.listPendingInvites(ids.friend)).toEqual([current]);
    await sharing.declineInvite(current.id, as("friend"));
  });

  it("admits only one of two people waiting for the eighth place on distinct links", async () => {
    const projectId = await project("Holiday");
    const members = await database.db
      .insert(users)
      .values(
        Array.from({ length: 6 }, (_, index) => ({
          displayName: `Guest ${index}`,
          email: `guest${index}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        })),
      )
      .returning();
    await database.db.insert(projectMembers).values(
      members.map(({ id }) => ({
        joinedAt: instant,
        memberUserId: id,
        ownerUserId: ids.owner,
        projectId,
      })),
    );
    const first = await sharing.createInviteLink(projectId, as("owner"));
    const second = await sharing.createInviteLink(projectId, as("owner"));
    const { joins } = await database.db.transaction(async (tx) => {
      await tx.select().from(taskProjects).where(eq(taskProjects.id, projectId)).for("update");
      const joins = Promise.allSettled([
        sharing.acceptInvite({ token: first.token }, as("joiner")),
        sharing.acceptInvite({ token: second.token }, as("friend")),
      ]);
      await waitForLock("task_projects", 2);
      return { joins };
    });
    const results = await joins;
    expect(results).toContainEqual(
      expect.objectContaining({
        status: "rejected",
        reason: expect.objectContaining({
          code: "conflict",
          details: { code: "shared_project_full" },
        }),
      }),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const roster = await sharing.getSharedProject(projectId, ids.owner);
    expect(roster.members).toHaveLength(8);
    const joinerWon = results[0].status === "fulfilled";
    const unused = joinerWon ? second : first;
    const replay = await sharing.acceptInvite(
      { token: unused.token },
      as(joinerWon ? "joiner" : "friend"),
    );
    expect(replay.members).toHaveLength(8);
    const links = await database.db
      .select()
      .from(projectInvites)
      .where(eq(projectInvites.projectId, projectId));
    expect(links.map((link) => link.usedCount).sort()).toEqual([0, 1]);
    expect(links.find((link) => link.id === unused.id)?.usedCount).toBe(0);
  });

  it.each(["task_projects", "project_members"])(
    "rolls back a join that expires waiting on %s",
    async (table) => {
      const projectId = await project(`Limited time ${table}`);
      let clock = instant;
      const timed = createSharingService({ db: database.db, now: () => clock });
      const link = await timed.createInviteLink(projectId, as("owner"));
      if (table === "project_members") {
        await database.db.insert(projectMembers).values({
          joinedAt: instant,
          leftAt: instant,
          state: "left",
          memberUserId: ids.visitor,
          ownerUserId: ids.owner,
          projectId,
        });
      }
      const { join } = await database.db.transaction(async (tx) => {
        if (table === "task_projects") {
          await tx.select().from(taskProjects).where(eq(taskProjects.id, projectId)).for("update");
        } else {
          await tx
            .select()
            .from(projectMembers)
            .where(eq(projectMembers.projectId, projectId))
            .for("update");
        }
        const join = Promise.allSettled([timed.acceptInvite({ token: link.token }, as("visitor"))]);
        await waitForLock(table);
        clock = new Date(link.expiresAt);
        return { join };
      });
      expect(await join).toMatchObject(unavailableJoin);
      expect((await sharing.listFriends(ids.visitor)).friends).toEqual([]);
      expect(await sharing.listSharedProjects(ids.visitor)).toEqual([]);
      await expect(timed.previewInvite(link.token, ids.visitor)).rejects.toMatchObject({
        code: "not_found",
        details: { code: "invite_unavailable" },
      });
      await expect(sharing.previewInvite(link.token, ids.visitor)).resolves.toMatchObject({
        id: link.id,
      });
    },
  );

  it("honors a block committed while the join waits for the Project", async () => {
    const projectId = await project("Private");
    const link = await sharing.createInviteLink(projectId, as("owner"));
    const { join } = await database.db.transaction(async (tx) => {
      await tx.select().from(taskProjects).where(eq(taskProjects.id, projectId)).for("update");
      const join = Promise.allSettled([sharing.acceptInvite({ token: link.token }, as("visitor"))]);
      await waitForLock("task_projects");
      await sharing.block(ids.visitor, as("owner"));
      return { join };
    });
    expect(await join).toMatchObject(unavailableJoin);
    expect(await sharing.listSharedProjects(ids.visitor)).toEqual([]);
    expect((await sharing.listFriends(ids.owner)).blocked).toMatchObject([{ userId: ids.visitor }]);
    await sharing.unblock(ids.visitor, as("owner"));
    await expect(sharing.previewInvite(link.token, ids.visitor)).resolves.toMatchObject({
      id: link.id,
    });
  });

  it.each(["stranger", "member"])("denies a %s when a pending block commits", async (role) => {
    const projectId = await project(`Shared plans ${role}`);
    if (role === "member") {
      const first = await sharing.createInviteLink(projectId, as("owner"));
      await sharing.acceptInvite({ token: first.token }, as("visitor"));
      await sharing.removeFriend(ids.owner, as("visitor"));
    }
    const link = await sharing.createInviteLink(projectId, as("owner"));
    const { join } = await database.db.transaction(async (tx) => {
      const blocking = createSharingService({ db: tx, now: () => instant });
      await blocking.block(ids.owner, as("visitor"));
      const join = Promise.allSettled([sharing.acceptInvite({ token: link.token }, as("visitor"))]);
      await waitForLock(role === "member" ? "project_members" : "friendships");
      return { join };
    });
    expect(await join).toMatchObject(unavailableJoin);
    expect(await sharing.listSharedProjects(ids.visitor)).toEqual([]);
    expect((await sharing.listFriends(ids.visitor)).blocked).toMatchObject([{ userId: ids.owner }]);
    await sharing.unblock(ids.owner, as("visitor"));
    await expect(sharing.previewInvite(link.token, ids.visitor)).resolves.toMatchObject({
      id: link.id,
    });
  });

  it.each(["invite", "block"])(
    "keeps direct invites unavailable after unblock when %s wins the lock",
    async (first) => {
      const projectId = await project(`Blocked ${first}`);
      await database.db
        .insert(friendships)
        .values({ ...pair(ids.owner, ids.visitor), state: "active" });
      const { waiting } = await database.db.transaction(async (tx) => {
        const holding = createSharingService({ db: tx, now: () => instant });
        if (first === "invite") {
          await holding.inviteFriend(projectId, ids.visitor, as("owner"));
        } else {
          await holding.block(ids.owner, as("visitor"));
        }
        const waiting = Promise.allSettled([
          first === "invite"
            ? sharing.block(ids.owner, as("visitor"))
            : sharing.inviteFriend(projectId, ids.visitor, as("owner")),
        ]);
        await waitForLock("friendships");
        return { waiting };
      });
      expect(await waiting).toMatchObject(
        first === "invite"
          ? [{ status: "fulfilled" }]
          : [{ status: "rejected", reason: { code: "not_found" } }],
      );
      await sharing.unblock(ids.owner, as("visitor"));
      expect(await sharing.listPendingInvites(ids.visitor)).toEqual([]);
      const stored = await database.db
        .select()
        .from(projectInvites)
        .where(eq(projectInvites.projectId, projectId));
      if (first === "block") {
        expect(stored).toEqual([]);
      } else {
        expect(stored).toMatchObject([{ revokedAt: instant, declinedAt: null, usedCount: 0 }]);
        const [invite] = stored;
        if (!invite) throw new Error("Expected a revoked invite");
        await expect(
          sharing.acceptInvite({ inviteId: invite.id }, as("visitor")),
        ).rejects.toMatchObject({ code: "not_found" });
        await expect(sharing.declineInvite(invite.id, as("visitor"))).rejects.toMatchObject({
          code: "not_found",
        });
      }
    },
  );

  it.each(["accept", "decline"])(
    "records only the first response when %s wins the invite lock",
    async (first) => {
      const projectId = await project(`Respond ${first}`);
      const { id: inviteId } = await sharing.inviteFriend(projectId, ids.friend, as("owner"));
      const friend = as("friend");
      const { waiting } = await database.db.transaction(async (tx) => {
        const holding = createSharingService({ db: tx, now: () => instant });
        if (first === "accept") {
          await holding.acceptInvite({ inviteId }, friend);
        } else {
          await holding.declineInvite(inviteId, friend);
        }
        const waiting = Promise.allSettled([
          first === "accept"
            ? sharing.declineInvite(inviteId, friend)
            : sharing.acceptInvite({ inviteId }, friend),
        ]);
        await waitForLock("project_invites");
        return { waiting };
      });
      expect(await waiting).toMatchObject([{ status: "rejected", reason: { code: "not_found" } }]);
      const [stored] = await database.db
        .select()
        .from(projectInvites)
        .where(eq(projectInvites.id, inviteId));
      expect(stored).toMatchObject(
        first === "accept"
          ? { usedCount: 1, declinedAt: null }
          : { usedCount: 0, declinedAt: instant },
      );
      const roster = await sharing.getSharedProject(projectId, ids.owner);
      expect(roster.members.map((member) => member.userId)).toEqual(
        first === "accept" ? [ids.owner, ids.friend] : [ids.owner],
      );
    },
  );

  it("keeps direct invites human-only and drops them from pending at expiry", async () => {
    const projectId = await project("Direct");
    const invite = await sharing.inviteFriend(projectId, ids.friend, as("owner"));
    const friend = as("friend");
    await expect(
      sharing.acceptInvite(
        { inviteId: invite.id },
        {
          ...friend,
          principal: { ...friend.principal, actorType: "agent", actorId: "agent" },
        },
      ),
    ).rejects.toMatchObject({ code: "forbidden", details: { code: "sharing_requires_person" } });
    expect(await sharing.listPendingInvites(ids.friend)).toEqual([invite]);
    let clock = instant;
    const expired = createSharingService({ db: database.db, now: () => clock });
    const { decline } = await database.db.transaction(async (tx) => {
      await tx.select().from(projectInvites).where(eq(projectInvites.id, invite.id)).for("update");
      const decline = Promise.allSettled([expired.declineInvite(invite.id, friend)]);
      await waitForLock("project_invites");
      clock = new Date(invite.expiresAt);
      return { decline };
    });
    expect(await decline).toMatchObject([{ status: "rejected", reason: { code: "not_found" } }]);
    expect(await sharing.listPendingInvites(ids.friend)).toEqual([invite]);
    expect(await expired.listPendingInvites(ids.friend)).toEqual([]);
    await expect(expired.acceptInvite({ inviteId: invite.id }, friend)).rejects.toMatchObject({
      code: "not_found",
      details: { code: "invite_unavailable" },
    });
  });

  it("requires the bearer token even when the link ID is known", async () => {
    const projectId = await project("Link access");
    const link = await sharing.createInviteLink(projectId, as("owner"));
    await expect(sharing.acceptInvite({ inviteId: link.id }, as("visitor"))).rejects.toMatchObject({
      code: "not_found",
      details: { code: "invite_unavailable" },
    });
    const [unused] = await database.db
      .select()
      .from(projectInvites)
      .where(eq(projectInvites.id, link.id));
    expect(unused?.usedCount).toBe(0);
    expect((await sharing.getSharedProject(projectId, ids.owner)).members).toHaveLength(1);
    await expect(sharing.acceptInvite({ token: link.token }, as("visitor"))).resolves.toMatchObject(
      {
        id: projectId,
        access: "member",
      },
    );
  });

  it.each(["archive", "delete"])(
    "stops both invitation types when a List %s wins the lock",
    async (change) => {
      const [parent] = await database.db
        .insert(taskLists)
        .values({
          userId: ids.owner,
          name: change,
          normalizedName: change,
        })
        .returning();
      if (!parent) throw new Error("Missing parent List");
      const projectId = await project("Hidden project", parent.id);
      const link = await sharing.createInviteLink(projectId, as("owner"));
      const direct = await sharing.inviteFriend(projectId, ids.friend, as("owner"));
      expect(await sharing.listPendingInvites(ids.friend)).toContainEqual(direct);
      const { waiting } = await database.db.transaction(async (tx) => {
        if (change === "archive") {
          const lists = createTaskListService({ db: tx, now: () => instant });
          await lists.archive(parent.id, { resolution: "archive_contents_together" }, as("owner"));
        } else {
          await tx.update(taskLists).set({ deletedAt: instant }).where(eq(taskLists.id, parent.id));
        }
        const waiting = Promise.allSettled([
          sharing.acceptInvite({ token: link.token }, as("visitor")),
          sharing.acceptInvite({ inviteId: direct.id }, as("friend")),
          sharing.createInviteLink(projectId, as("owner")),
          sharing.inviteFriend(projectId, ids.friend, as("owner")),
        ]);
        await waitForLock("task_lists", 4);
        return { waiting };
      });
      const results = await waiting;
      for (const result of results) {
        expect(result).toMatchObject({ status: "rejected", reason: { code: "not_found" } });
      }
      await expect(sharing.previewInvite(link.token, ids.visitor)).rejects.toMatchObject({
        code: "not_found",
        details: { code: "invite_unavailable" },
      });
      expect((await sharing.listPendingInvites(ids.friend)).map(({ id }) => id)).not.toContain(
        direct.id,
      );
      const stored = await database.db
        .select()
        .from(projectInvites)
        .where(eq(projectInvites.projectId, projectId));
      expect(stored.map(({ usedCount }) => usedCount)).toEqual([0, 0]);
      expect(
        await database.db
          .select()
          .from(projectMembers)
          .where(eq(projectMembers.projectId, projectId)),
      ).toEqual([]);
    },
  );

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

  it.each([
    ["joiner", "visitor"],
    ["visitor", "joiner"],
  ] as const)("keeps each person's own block when %s lifts theirs first", async (first, second) => {
    await sharing.block(ids.visitor, as("joiner"));
    await sharing.block(ids.joiner, as("visitor"));
    // Blocking twice changes nothing.
    await sharing.block(ids.visitor, as("joiner"));
    expect((await sharing.listFriends(ids.joiner)).blocked).toMatchObject([
      { userId: ids.visitor },
    ]);
    expect((await sharing.listFriends(ids.visitor)).blocked).toMatchObject([
      { userId: ids.joiner },
    ]);

    await sharing.unblock(ids[second], as(first));
    expect((await sharing.listFriends(ids[first])).blocked).toEqual([]);
    expect((await sharing.listFriends(ids[second])).blocked).toMatchObject([
      { userId: ids[first] },
    ]);
    await expect(sharing.unblock(ids[second], as(first))).rejects.toMatchObject({
      code: "not_found",
    });

    await sharing.unblock(ids[first], as(second));
    expect((await sharing.listFriends(ids[second])).blocked).toEqual([]);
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
