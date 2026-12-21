import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import {
  activeReminderPreferences,
  auditEvents,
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
import {
  type AccessScope,
  createTaskInputSchema,
  createTaskProjectInputSchema,
  taskListQuerySchema,
  taskWorkspaceQuerySchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { createActiveReminderService } from "./active-reminder-service.js";
import { createSharingService } from "./sharing-service.js";
import { createTaskProjectService } from "./task-project-service.js";
import { createTaskService } from "./task-service.js";
import { createTaskWorkspaceService } from "./task-workspace-service.js";
import type { Principal } from "./types.js";

const instant = new Date("2026-12-10T15:00:00.000Z");
const dueToday = "2026-12-10T20:00:00.000Z";

describe.sequential("friends and shared Projects", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let sharing: ReturnType<typeof createSharingService>;
  let tasks: ReturnType<typeof createTaskService>;
  let workspace: ReturnType<typeof createTaskWorkspaceService>;
  let clock = instant;
  const ids: Record<"avery" | "sam" | "priya" | "stranger", string> = {
    avery: "",
    priya: "",
    sam: "",
    stranger: "",
  };
  let projectId = "";
  let listId = "";

  const principal = (
    userId: string,
    actorType: Principal["actorType"] = "user",
  ): { principal: Principal; requestId: string } => ({
    principal: {
      actorId: actorType === "user" ? userId : `agent-${userId}`,
      actorType,
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      userId,
    },
    requestId: "request",
  });
  const as = (who: keyof typeof ids, actorType: Principal["actorType"] = "user") =>
    principal(ids[who], actorType);

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const created = await database.db
      .insert(users)
      .values(
        (["avery", "sam", "priya", "stranger"] as const).map((name) => ({
          displayName: name[0]?.toUpperCase() + name.slice(1),
          email: `${name}@example.com`,
          passwordHash: "unused",
          planningTimezone: "America/New_York",
        })),
      )
      .returning();
    for (const user of created) {
      ids[user.email.split("@")[0] as keyof typeof ids] = user.id;
    }
    const [list] = await database.db
      .insert(taskLists)
      .values({ name: "Home", normalizedName: "home", userId: ids.avery })
      .returning();
    if (!list) throw new Error("Fixture list was not created");
    listId = list.id;
    for (const name of ["sam", "priya", "stranger"] as const) {
      await database.db
        .insert(taskLists)
        .values({ kind: "inbox", name: "Inbox", normalizedName: "inbox", userId: ids[name] })
        .onConflictDoNothing();
    }
    await database.db
      .insert(taskLists)
      .values({ kind: "inbox", name: "Inbox", normalizedName: "inbox", userId: ids.avery })
      .onConflictDoNothing();
    const [project] = await database.db
      .insert(taskProjects)
      .values({
        listId,
        name: "Move to the new apartment",
        normalizedName: "move to the new apartment",
        userId: ids.avery,
      })
      .returning();
    if (!project) throw new Error("Fixture project was not created");
    projectId = project.id;
    const now = () => clock;
    sharing = createSharingService({ db: database.db, now });
    tasks = createTaskService({ db: database.db, movePreviewSecret: "secret", now });
    workspace = createTaskWorkspaceService({ cursorSecret: "secret", db: database.db, now });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  const createTask = (who: keyof typeof ids, input: Record<string, unknown>) =>
    tasks.create(createTaskInputSchema.parse(input), as(who));
  const listTasks = (who: keyof typeof ids, query: Record<string, unknown>) =>
    tasks.list(ids[who], taskListQuerySchema.parse(query));
  const listWorkspace = (who: keyof typeof ids, query: Record<string, unknown>) =>
    workspace.list(ids[who], taskWorkspaceQuerySchema.parse(query));
  const join = async (who: keyof typeof ids) => {
    const link = await sharing.createInviteLink(projectId, as("avery"));
    return sharing.acceptInvite({ token: link.token }, as(who));
  };

  const waitForBlocked = (tx: Pick<DatabaseClient["db"], "execute">, count = 1) =>
    vi.waitFor(
      async () => {
        const locks = await tx.execute(sql`
        SELECT DISTINCT pid FROM pg_locks
        WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
      `);
        expect(locks.rowCount).toBe(count);
      },
      { timeout: 10_000 },
    );

  it("keeps an unshared Project private", async () => {
    const task = await createTask("avery", {
      projectId,
      title: "Book the movers",
      dueAt: dueToday,
    });
    expect(task.createdByUserId).toBe(ids.avery);
    await expect(tasks.get(task.id, ids.sam)).rejects.toMatchObject({ code: "not_found" });
    expect((await listTasks("sam", { projectId })).items).toEqual([]);
    expect(await sharing.listSharedProjects(ids.avery)).toEqual([]);
    await expect(sharing.getSharedProject(projectId, ids.sam)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("joins through a link, makes friends, and opens the Project to the member", async () => {
    const link = await sharing.createInviteLink(projectId, as("avery"));
    expect(link.token.length).toBeGreaterThan(20);
    const [stored] = await database.db
      .select()
      .from(projectInvites)
      .where(eq(projectInvites.id, link.id));
    expect(stored?.tokenHash).not.toBe(link.token);
    const preview = await sharing.previewInvite(link.token, ids.sam);
    expect(preview).toMatchObject({
      invitedBy: { displayName: "Avery", userId: ids.avery },
      openTaskCount: 1,
      projectName: "Move to the new apartment",
    });
    await expect(sharing.previewInvite(link.token, ids.avery)).rejects.toMatchObject({
      code: "conflict",
    });
    const project = await sharing.acceptInvite({ token: link.token }, as("sam"));
    expect(project.access).toBe("member");
    expect(project.members.map((member) => [member.displayName, member.role])).toEqual([
      ["Avery", "owner"],
      ["Sam", "member"],
    ]);
    await expect(sharing.acceptInvite({ token: link.token }, as("priya"))).rejects.toMatchObject({
      code: "not_found",
    });
    const friends = await sharing.listFriends(ids.sam);
    expect(friends.friends).toEqual([
      expect.objectContaining({
        displayName: "Avery",
        sharedProjects: [{ id: projectId, name: "Move to the new apartment" }],
      }),
    ]);
    expect((await sharing.listSharedProjects(ids.avery))[0]?.access).toBe("owner");
    expect((await sharing.listSharedProjects(ids.sam))[0]?.access).toBe("member");
    const visible = await listTasks("sam", { projectId });
    expect(visible.items.map((task) => task.title)).toEqual(["Book the movers"]);
    const projectWorkspace = await listWorkspace("sam", { projectId });
    expect(projectWorkspace.items.map((item) => item.record.title)).toEqual(["Book the movers"]);
    expect((await listTasks("stranger", { projectId })).items).toEqual([]);
  });

  it("lets members add, complete and reopen Tasks that stay in the owner's account", async () => {
    await database.db.insert(activeReminderPreferences).values({
      userId: ids.sam,
      defaultActiveReminder: false,
      defaultTaskActiveReminder: true,
      revision: 1,
    });
    const added = await createTask("sam", {
      projectId,
      title: "Pack the kitchen",
      dueAt: dueToday,
    });
    expect(added.activeReminder).toBe(true);
    for (const who of ["avery", "sam"] as const) {
      expect(await cards(who)).not.toContain(added.id);
      expect(await alerts(who)).not.toContain(added.id);
    }
    await tasks.update(added.id, { dueAt: null }, as("sam"));
    const [row] = await database.db.select().from(reminders).where(eq(reminders.id, added.id));
    expect(row).toMatchObject({ createdByUserId: ids.sam, userId: ids.avery, taskListId: listId });
    await expect(
      createTask("sam", {
        listId: (await sharing.getSharedProject(projectId, ids.sam)).listId,
        projectId,
        title: "Same list",
      }),
    ).resolves.toMatchObject({ projectId });
    const completed = await tasks.complete(added.id, {}, as("sam"));
    expect(completed.completedByUserId).toBe(ids.sam);
    const reopened = await tasks.reopen(added.id, {}, as("avery"));
    expect(reopened.completedByUserId).toBeNull();
    await expect(tasks.complete(added.id, {}, as("stranger"))).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(createTask("stranger", { projectId, title: "Not mine" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("keeps a shared Task in its Project", async () => {
    const memberTask = await createTask("sam", { projectId, title: "Measure the living room" });
    const [inbox] = await database.db
      .select()
      .from(taskLists)
      .where(and(eq(taskLists.userId, ids.avery), eq(taskLists.kind, "inbox")));
    if (!inbox) throw new Error("Inbox missing");
    await expect(
      tasks.previewMove(memberTask.id, { destinationListId: inbox.id }, as("sam")),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      tasks.previewMove(memberTask.id, { destinationListId: inbox.id }, as("avery")),
    ).rejects.toMatchObject({ code: "forbidden" });
    const ownerTask = await createTask("avery", { projectId, title: "Owner's own" });
    await expect(
      tasks.previewMove(ownerTask.id, { destinationListId: inbox.id }, as("avery")),
    ).resolves.toMatchObject({ taskId: ownerTask.id });
  });

  const cards = async (who: keyof typeof ids) =>
    (
      await createActiveReminderService({
        db: database.db,
        now: () => instant,
        cursorSecret: "fixture",
      }).listCandidates(ids[who], {})
    ).items.map((item) => item.id);
  const alerts = async (who: keyof typeof ids) =>
    (await tasks.list(ids[who], { lifecycle: "open", limit: 100 }, true)).items.map(
      (item) => item.id,
    );

  it("hands Tasks to one member and shows them only in that person's day", async () => {
    const [movers] = (await listTasks("avery", { projectId, query: "Book the movers" })).items;
    if (!movers) throw new Error("Task missing");
    await expect(
      sharing.assignTask(movers.id, { assigneeUserId: ids.stranger }, as("avery")),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      tasks.update(movers.id, { scheduledAt: dueToday }, as("sam")),
    ).rejects.toMatchObject({ code: "forbidden" });
    const activated = await tasks.update(
      movers.id,
      { activeReminder: true, dueAt: dueToday },
      as("sam"),
    );
    expect(await cards("avery")).not.toContain(movers.id);
    expect(await alerts("avery")).not.toContain(movers.id);
    expect(await cards("sam")).not.toContain(movers.id);
    const assigned = await sharing.assignTask(
      movers.id,
      { assigneeUserId: ids.sam, expectedRevision: activated.revision },
      as("avery"),
    );
    expect(assigned.assigneeUserId).toBe(ids.sam);
    expect(await cards("sam")).toContain(movers.id);
    expect(await alerts("sam")).toContain(movers.id);
    expect(await cards("stranger")).not.toContain(movers.id);
    expect(await cards("avery")).not.toContain(movers.id);
    await expect(tasks.get(movers.id, ids.avery, true)).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await tasks.get(movers.id, ids.sam, true)).id).toBe(movers.id);
    await expect(
      sharing.assignTask(movers.id, { assigneeUserId: ids.sam, expectedRevision: 1 }, as("avery")),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      sharing.assignTask(movers.id, { assigneeUserId: null }, as("stranger")),
    ).rejects.toMatchObject({ code: "not_found" });
    const planned = await tasks.update(movers.id, { scheduledAt: dueToday }, as("sam"));
    expect(planned.scheduledAt).toBe(dueToday);
    await expect(tasks.update(movers.id, { scheduledAt: null }, as("avery"))).rejects.toMatchObject(
      { code: "forbidden" },
    );
    // The work day is the planner's own too: only Sam sets it, and only Sam sees it.
    await expect(
      tasks.update(movers.id, { workDay: "2026-12-11" }, as("avery")),
    ).rejects.toMatchObject({ code: "forbidden" });
    const workDay = await tasks.update(movers.id, { workDay: "2026-12-11" }, as("sam"));
    expect(workDay).toMatchObject({ workDay: "2026-12-11", dueAt: dueToday });
    expect(await tasks.get(movers.id, ids.sam)).toMatchObject({ workDay: "2026-12-11" });
    const averyView = (await listWorkspace("avery", { projectId })).items.find(
      (item) => item.record.id === movers.id,
    );
    expect(averyView?.record).toMatchObject({ workDay: null, scheduledAt: null });

    const samToday = await listTasks("sam", { view: "today" });
    expect(samToday.items.map((task) => task.title)).toEqual(["Book the movers"]);
    const averyToday = await listTasks("avery", { view: "today" });
    expect(averyToday.items.map((task) => task.title)).not.toContain("Book the movers");
    const samWorkspace = await listWorkspace("sam", { view: "today" });
    expect(samWorkspace.items.map((item) => item.record.title)).toEqual(["Book the movers"]);
    const averyWorkspace = await listWorkspace("avery", { view: "all" });
    expect(averyWorkspace.items.map((item) => item.record.title)).not.toContain("Book the movers");
    // The iPhone checklist reads the personal workspace across a multi-day window.
    for (const window of [
      { dueBefore: "2026-12-14T05:00:00Z" },
      { kind: "task", scheduledAfter: instant.toISOString(), scheduledBefore: dueToday },
    ]) {
      const query = { view: "all", status: "open", ...window };
      const incoming = await listWorkspace("sam", query);
      const outgoing = await listWorkspace("avery", query);
      expect(incoming.items.map((item) => item.record.id)).toContain(movers.id);
      expect(outgoing.items.map((item) => item.record.id)).not.toContain(movers.id);
    }
    const averyProject = await listWorkspace("avery", { projectId });
    expect(averyProject.items.map((item) => item.record.title)).toContain("Book the movers");
    expect((await sharing.getSharedProject(projectId, ids.sam)).assignedToMeCount).toBe(1);

    const reassigned = await sharing.assignTask(
      movers.id,
      { assigneeUserId: ids.avery },
      as("sam"),
    );
    expect(await cards("sam")).not.toContain(movers.id);
    expect(await cards("avery")).toContain(movers.id);
    expect(await alerts("sam")).not.toContain(movers.id);
    await expect(tasks.get(movers.id, ids.sam, true)).rejects.toMatchObject({ code: "not_found" });
    expect(reassigned).toMatchObject({
      assigneeUserId: ids.avery,
      scheduledAt: null,
      workDay: null,
    });
    expect(
      (await sharing.assignTask(movers.id, { assigneeUserId: ids.avery }, as("sam"))).revision,
    ).toBe(reassigned.revision);
    const returned = await sharing.assignTask(movers.id, { assigneeUserId: ids.sam }, as("avery"));
    // Handing the Task away cleared Sam's earlier work day rather than hiding it.
    expect(await tasks.get(returned.id, ids.sam)).toMatchObject({
      workDay: null,
      scheduledAt: null,
    });
  });

  it("refuses social actions to agents but lets them assign", async () => {
    await expect(sharing.createInviteLink(projectId, as("avery", "agent"))).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(sharing.leave(projectId, as("sam", "agent"))).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(sharing.block(ids.avery, as("sam", "agent"))).rejects.toMatchObject({
      code: "forbidden",
    });
    const [task] = (await listTasks("avery", { projectId, query: "Owner's own" })).items;
    if (!task) throw new Error("Task missing");
    await expect(
      sharing.assignTask(task.id, { assigneeUserId: ids.sam }, as("avery", "agent")),
    ).resolves.toMatchObject({ assigneeUserId: ids.sam });
  });

  it("invites a friend directly, and the friend can decline or accept", async () => {
    await expect(sharing.inviteFriend(projectId, ids.priya, as("avery"))).rejects.toMatchObject({
      code: "not_found",
    });
    await database.db.insert(friendships).values({
      state: "active",
      userHighId: ids.avery > ids.priya ? ids.avery : ids.priya,
      userLowId: ids.avery > ids.priya ? ids.priya : ids.avery,
    });
    await expect(sharing.inviteFriend(projectId, ids.sam, as("avery"))).rejects.toMatchObject({
      code: "conflict",
    });
    const first = await sharing.inviteFriend(projectId, ids.priya, as("avery"));
    expect((await sharing.listPendingInvites(ids.priya)).map((invite) => invite.id)).toEqual([
      first.id,
    ]);
    expect(await sharing.listPendingInvites(ids.sam)).toEqual([]);
    await expect(sharing.declineInvite(first.id, as("sam"))).rejects.toMatchObject({
      code: "not_found",
    });
    await sharing.declineInvite(first.id, as("priya"));
    expect(await sharing.listPendingInvites(ids.priya)).toEqual([]);
    await expect(sharing.acceptInvite({ inviteId: first.id }, as("priya"))).rejects.toMatchObject({
      code: "not_found",
    });
    const second = await sharing.inviteFriend(projectId, ids.priya, as("avery"));
    await expect(sharing.acceptInvite({ inviteId: second.id }, as("sam"))).rejects.toMatchObject({
      code: "not_found",
    });
    const joined = await sharing.acceptInvite({ inviteId: second.id }, as("priya"));
    expect(joined.members.map((member) => member.displayName)).toEqual(["Avery", "Sam", "Priya"]);
  });

  it("keeps private timing out of shared sorting, cursors, mutations and the actor's history", async () => {
    const filters = { projectId, query: "Slot privacy", limit: 1 };
    const original = {
      projectId,
      title: "Slot privacy A",
      dueAt: dueToday,
      listId,
      idempotencyKey: crypto.randomUUID(),
    };
    const { id } = await createTask("avery", original);
    const later = await createTask("avery", {
      projectId,
      title: "Slot privacy B",
      dueAt: "2026-12-10T21:00:00.000Z",
    });
    await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("avery"));
    const scheduledAt = "2026-12-10T17:30:00.000Z";
    const today = { ...filters, view: "today" };
    const bySlot = { ...filters, group: "date", sort: "reserved" };
    const before = await listTasks("priya", today);
    const first = await listWorkspace("priya", bySlot);
    expect(first.total).toBe(2);
    if (!first.nextCursor) throw new Error("Workspace cursor missing");
    // Older cursors could place this Task in the reserved group by Sam's time.
    const oldToday = Buffer.from(
      JSON.stringify({ version: 1, group: 1, orderedAt: scheduledAt, id }),
    ).toString("base64url");
    await expect(listTasks("priya", { ...today, cursor: oldToday })).rejects.toMatchObject({
      code: "invalid_request",
    });
    const [encoded] = first.nextCursor.split(".");
    if (!encoded) throw new Error("Workspace cursor payload missing");
    const oldWorkspace = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")),
        version: 2,
      }),
    ).toString("base64url");
    const signature = createHmac("sha256", "secret")
      .update(`task-workspace:${oldWorkspace}`)
      .digest("hex");
    await expect(
      listWorkspace("priya", { ...bySlot, cursor: `${oldWorkspace}.${signature}` }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await tasks.update(id, { scheduledAt }, as("sam"));
    const after = await listTasks("priya", today);
    expect(after.nextCursor).toEqual(before.nextCursor);
    expect(after.items[0]).toMatchObject({ id, scheduledAt: null, legacyStatus: "inbox" });
    expect(
      (await listTasks("priya", { ...today, cursor: after.nextCursor })).items.map(
        (task) => task.id,
      ),
    ).toEqual([later.id]);
    const page = await listWorkspace("priya", bySlot);
    expect(page.nextCursor).toEqual(first.nextCursor);
    const next = await listWorkspace("priya", { ...bySlot, cursor: page.nextCursor });
    const records = [...page.items, ...next.items];
    expect(records.map((item) => item.record.id).sort()).toEqual([id, later.id].sort());
    expect(records.find((item) => item.record.id === id)).toMatchObject({
      relevantAt: dueToday,
      record: { scheduledAt: null, legacyStatus: "inbox" },
    });
    expect((await listWorkspace("priya", { ...filters, reserved: "none" })).total).toBe(2);
    expect((await listWorkspace("sam", { ...filters, reserved: "none" })).total).toBe(1);
    expect((await listTasks("priya", { ...filters, view: "scheduled" })).items).toEqual([]);
    expect((await listTasks("sam", { ...filters, view: "scheduled" })).items[0]?.scheduledAt).toBe(
      scheduledAt,
    );
    const hidden = { id, scheduledAt: null, legacyStatus: "inbox" };
    expect(await createTask("avery", original)).toMatchObject(hidden);
    expect(await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("priya"))).toMatchObject(
      hidden,
    );
    expect(await tasks.update(id, { priority: "high" }, as("priya"))).toMatchObject(hidden);
    const [audit] = await database.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, id), eq(auditEvents.userId, ids.priya)));
    expect(audit?.before).toMatchObject(hidden);
    expect(audit?.after).toMatchObject(hidden);
    expect(await tasks.get(id, ids.sam)).toMatchObject({ scheduledAt, legacyStatus: "scheduled" });
    expect(await sharing.assignTask(id, { assigneeUserId: ids.priya }, as("sam"))).toMatchObject(
      hidden,
    );
    expect(await tasks.get(id, ids.priya)).toMatchObject(hidden);
    await expect(
      createTask("priya", { projectId, title: "Plan for another", scheduledAt }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("replays a member's legacy scheduled create without allowing a new reservation", async () => {
    const original = {
      listId,
      projectId,
      title: "Old scheduled create",
      scheduledAt: dueToday,
      timezone: "Asia/Tokyo",
      idempotencyKey: crypto.randomUUID(),
    };
    // Seed the legacy creator while keeping the real scheduled-create fingerprint.
    const { id, revision } = await createTask("avery", original);
    await database.db
      .update(reminders)
      .set({ createdByUserId: ids.sam })
      .where(eq(reminders.id, id));
    expect(await createTask("sam", original)).toMatchObject({
      id,
      revision,
      scheduledAt: null,
      timezone: null,
      legacyStatus: "inbox",
    });
    expect(await tasks.get(id, ids.avery)).toMatchObject({
      revision,
      scheduledAt: dueToday,
      timezone: original.timezone,
    });
    await expect(createTask("priya", original)).rejects.toMatchObject({ code: "not_found" });
    await expect(
      createTask("sam", { ...original, idempotencyKey: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("clears both timing fields together and keeps private zones under the planner's control", async () => {
    const deadline = { dueAt: dueToday, timezone: "America/New_York" };
    const scheduledAt = "2026-12-10T17:30:00.000Z";
    const { id } = await createTask("avery", { projectId, title: "Timing changes" });
    await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("avery"));
    await tasks.update(id, { ...deadline, scheduledAt }, as("sam"));
    expect(await tasks.update(id, { scheduledAt: null }, as("sam"))).toMatchObject({
      ...deadline,
      scheduledAt: null,
    });
    for (const patch of [{}, { timezone: "Asia/Tokyo" }]) {
      await tasks.update(id, { ...deadline, scheduledAt }, as("sam"));
      const cleared = { scheduledAt: null, dueAt: null, timezone: null };
      expect(
        await tasks.update(id, { scheduledAt: null, dueAt: null, ...patch }, as("sam")),
      ).toMatchObject(cleared);
      expect(await tasks.get(id, ids.sam)).toMatchObject(cleared);
    }

    for (const slot of [null, scheduledAt]) {
      for (const timezone of ["Asia/Tokyo", null]) {
        await tasks.update(id, { ...deadline, scheduledAt: slot }, as("sam"));
        expect(await tasks.update(id, { dueAt: null, timezone }, as("priya"))).toMatchObject({
          dueAt: null,
          scheduledAt: null,
          timezone: null,
          legacyStatus: "inbox",
        });
        expect(await tasks.get(id, ids.sam)).toMatchObject({
          dueAt: null,
          scheduledAt: slot,
          timezone: slot ? deadline.timezone : null,
        });
      }
    }
  });

  it("keeps a slot-only zone out of shared reads and audits without losing deadline zones", async () => {
    const { id } = await createTask("avery", { projectId, title: "Plan handover" });
    await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("avery"));
    const privateTime = { scheduledAt: dueToday, timezone: "Asia/Tokyo" };
    const hidden = { id, scheduledAt: null, timezone: null, legacyStatus: "inbox" };
    await tasks.update(id, privateTime, as("sam"));
    expect(await tasks.get(id, ids.avery)).toMatchObject(hidden);
    expect(await tasks.update(id, { priority: "high" }, as("priya"))).toMatchObject(hidden);
    const [audit] = await database.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, id), eq(auditEvents.userId, ids.priya)));
    expect(audit?.before).toMatchObject(hidden);
    expect(audit?.after).toMatchObject(hidden);
    await expect(tasks.update(id, { timezone: null }, as("avery"))).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await tasks.get(id, ids.sam)).toMatchObject(privateTime);
    await sharing.assignTask(id, { assigneeUserId: ids.priya }, as("avery"));
    expect(await tasks.get(id, ids.priya)).toMatchObject(hidden);
    await tasks.update(id, privateTime, as("priya"));
    expect(await tasks.update(id, { scheduledAt: null }, as("priya"))).toMatchObject(hidden);

    await tasks.update(id, privateTime, as("priya"));
    const dueAt = "2026-12-12T18:00:00.000Z";
    expect(await tasks.update(id, { dueAt }, as("avery"))).toMatchObject({ ...hidden, dueAt });
    const deadline = { dueAt, timezone: "America/New_York" };
    await tasks.update(id, deadline, as("avery"));
    await tasks.update(id, { ...privateTime, dueAt }, as("priya"));
    expect(await tasks.get(id, ids.avery)).toMatchObject({ ...hidden, ...deadline });
    await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("avery"));
    expect(await tasks.get(id, ids.sam)).toMatchObject({ ...hidden, ...deadline });
  });

  it("drops another planner's assignment on detachment and keeps the owner's new time private on return", async () => {
    const [inbox] = await database.db
      .select()
      .from(taskLists)
      .where(and(eq(taskLists.userId, ids.avery), eq(taskLists.kind, "inbox")));
    if (!inbox) throw new Error("Inbox missing");
    const { id } = await createTask("avery", { projectId, title: "Return spare keys" });
    await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("avery"));
    await tasks.update(id, { scheduledAt: dueToday, timezone: "Asia/Tokyo" }, as("sam"));
    const move = async (destinationListId: string, destinationProjectId: string | null) => {
      const input = { destinationListId, destinationProjectId };
      const { previewToken } = await tasks.previewMove(id, input, as("avery"));
      return tasks.move(id, { ...input, previewToken }, as("avery"));
    };
    expect(await move(inbox.id, null)).toMatchObject({
      projectId: null,
      assigneeUserId: null,
      scheduledAt: null,
      timezone: null,
      legacyStatus: "inbox",
    });
    await expect(tasks.get(id, ids.sam)).rejects.toMatchObject({ code: "not_found" });
    const scheduledAt = "2026-12-11T19:00:00.000Z";
    expect(await tasks.update(id, { scheduledAt }, as("avery"))).toMatchObject({ scheduledAt });
    expect(await move(listId, projectId)).toMatchObject({ assigneeUserId: null, scheduledAt });
    for (const who of ["sam", "priya"] as const) {
      expect(await tasks.get(id, ids[who])).toMatchObject({
        scheduledAt: null,
        legacyStatus: "inbox",
      });
      expect(
        (
          await listTasks(who, {
            projectId,
            scheduledAfter: scheduledAt,
            scheduledBefore: scheduledAt,
          })
        ).items,
      ).toEqual([]);
    }
  });

  it("keeps a whole Project's assignments but releases them on completion moves and detached restores", async () => {
    const projects = createTaskProjectService({
      db: database.db,
      now: () => clock,
      movePreviewSecret: "secret",
    });
    const project = await projects.create(
      createTaskProjectInputSchema.parse({
        listId,
        name: "Handover",
        idempotencyKey: crypto.randomUUID(),
      }),
      as("avery"),
    );
    const invite = await sharing.createInviteLink(project.id, as("avery"));
    await sharing.acceptInvite({ token: invite.token }, as("sam"));
    const plan = async (title: string, who: "sam" | "avery") => {
      const { id } = await createTask("avery", { projectId: project.id, title });
      await sharing.assignTask(id, { assigneeUserId: ids[who] }, as("avery"));
      await tasks.update(id, { scheduledAt: dueToday, timezone: "Asia/Tokyo" }, as(who));
      return id;
    };
    const memberTask = await plan("Inspect apartment", "sam");
    const ownerTask = await plan("Call landlord", "avery");
    const trashed = await plan("Check windows", "sam");
    await tasks.trash(trashed, {}, as("avery"));
    const [inbox] = await database.db
      .select()
      .from(taskLists)
      .where(and(eq(taskLists.userId, ids.avery), eq(taskLists.kind, "inbox")));
    if (!inbox) throw new Error("Inbox missing");
    const destination = { destinationListId: inbox.id };
    const { previewToken } = await projects.previewMove(project.id, destination, as("avery"));
    await projects.move(project.id, { ...destination, previewToken }, as("avery"));
    expect(await tasks.get(memberTask, ids.sam)).toMatchObject({
      scheduledAt: dueToday,
      timezone: "Asia/Tokyo",
      assigneeUserId: ids.sam,
      projectId: project.id,
    });
    await projects.complete(
      project.id,
      { resolution: "move_open_tasks", destinationListId: listId },
      as("avery"),
    );
    const detached = { assigneeUserId: null, projectId: null };
    expect(await tasks.get(memberTask, ids.avery)).toMatchObject({
      ...detached,
      scheduledAt: null,
      timezone: null,
      legacyStatus: "inbox",
    });
    expect(await tasks.get(ownerTask, ids.avery)).toMatchObject({
      ...detached,
      scheduledAt: dueToday,
      timezone: "Asia/Tokyo",
      legacyStatus: "scheduled",
    });
    expect(await tasks.restore(trashed, {}, as("avery"))).toMatchObject({
      ...detached,
      scheduledAt: null,
      timezone: null,
      legacyStatus: "inbox",
    });
    await sharing.leave(project.id, as("sam"));
  });

  it("rechecks membership on create and never replays a Task moved into private work", async () => {
    const projects = createTaskProjectService({
      db: database.db,
      now: () => clock,
      movePreviewSecret: "secret",
    });
    const { id } = await projects.create(
      createTaskProjectInputSchema.parse({
        listId,
        name: "Packing plan",
        idempotencyKey: crypto.randomUUID(),
      }),
      as("avery"),
    );
    const rejoin = async () => {
      const link = await sharing.createInviteLink(id, as("avery"));
      await sharing.acceptInvite({ token: link.token }, as("sam"));
    };
    await rejoin();
    const request = { projectId: id, title: "Get boxes", idempotencyKey: crypto.randomUUID() };
    const created = await createTask("sam", { ...request, listId });
    expect(await createTask("sam", request)).toEqual(created);

    // Hold new work at its destination lock and a replay at its idempotency lock
    // until both requests have observed membership, then revoke it.
    const { waiting } = await database.db.transaction(async (tx) => {
      await tx.select().from(taskProjects).where(eq(taskProjects.id, id)).for("update");
      const key = `task-create:${ids.avery}:${request.idempotencyKey}`;
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
      const waiting = Promise.allSettled([
        createTask("sam", { projectId: id, title: "No longer allowed" }),
        createTask("sam", { ...request, listId }),
      ]);
      await waitForBlocked(tx, 2);
      await sharing.leave(id, as("sam"));
      return { waiting };
    });
    for (const result of await waiting) {
      expect(result).toMatchObject({ status: "rejected", reason: { code: "not_found" } });
    }
    expect((await listTasks("avery", { projectId: id })).items.map((task) => task.id)).toEqual([
      created.id,
    ]);

    const personal = { title: "Buy tape", listId, idempotencyKey: crypto.randomUUID() };
    const own = await createTask("avery", personal);
    const [inbox] = await database.db
      .select()
      .from(taskLists)
      .where(and(eq(taskLists.userId, ids.avery), eq(taskLists.kind, "inbox")));
    if (!inbox) throw new Error("Inbox missing");
    const destination = { destinationListId: inbox.id };
    for (const task of [created, own]) {
      const { previewToken } = await tasks.previewMove(task.id, destination, as("avery"));
      await tasks.move(task.id, { ...destination, previewToken }, as("avery"));
    }
    await tasks.update(created.id, { title: "Private follow-up" }, as("avery"));
    await rejoin();
    await expect(createTask("sam", { ...request, listId })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(createTask("sam", request)).rejects.toMatchObject({ code: "not_found" });
    expect(await createTask("avery", personal)).toMatchObject({ id: own.id, listId: inbox.id });
    await sharing.leave(id, as("sam"));
  }, 30_000);

  it("expires links after seven days", async () => {
    const link = await sharing.createInviteLink(projectId, as("avery"));
    clock = new Date(instant.getTime() + 8 * 24 * 60 * 60 * 1000);
    await expect(sharing.previewInvite(link.token, ids.stranger)).rejects.toMatchObject({
      code: "not_found",
    });
    clock = instant;
  });

  it("caps a shared Project at eight people", async () => {
    const extra = await database.db
      .insert(users)
      .values(
        Array.from({ length: 5 }, (_, index) => ({
          displayName: `Extra ${index}`,
          email: `extra-${index}@example.com`,
          passwordHash: "unused",
        })),
      )
      .returning();
    for (const user of extra) {
      const link = await sharing.createInviteLink(projectId, as("avery"));
      await sharing.acceptInvite({ token: link.token }, principal(user.id));
    }
    await expect(sharing.createInviteLink(projectId, as("avery"))).rejects.toMatchObject({
      code: "conflict",
    });
    for (const user of extra) {
      await sharing.removeMember(projectId, user.id, as("avery"));
    }
    await expect(sharing.removeMember(projectId, ids.stranger, as("avery"))).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(sharing.removeMember(projectId, ids.sam, as("sam"))).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("clears a member's assignments and plans when they leave", async () => {
    await expect(sharing.leave(projectId, as("avery"))).rejects.toMatchObject({ code: "conflict" });
    const slot = await createTask("avery", { projectId, title: "Release slot" });
    const due = await createTask("avery", {
      projectId,
      title: "Keep deadline",
      dueAt: dueToday,
      timezone: "Europe/Paris",
    });
    for (const { id } of [slot, due]) {
      await sharing.assignTask(id, { assigneeUserId: ids.sam }, as("avery"));
      await tasks.update(id, { scheduledAt: dueToday, timezone: "Asia/Tokyo" }, as("sam"));
    }
    await sharing.leave(projectId, as("sam"));
    expect(await tasks.get(slot.id, ids.avery)).toMatchObject({
      timezone: null,
      scheduledAt: null,
    });
    expect(await tasks.get(due.id, ids.avery)).toMatchObject({
      dueAt: dueToday,
      timezone: "Europe/Paris",
      scheduledAt: null,
    });
    expect(await cards("sam")).toEqual([]);
    expect(await alerts("sam")).toEqual([]);
    const held = await database.db
      .select()
      .from(reminders)
      .where(eq(reminders.assigneeUserId, ids.sam));
    expect(held).toEqual([]);
    expect((await listTasks("sam", { projectId })).items).toEqual([]);
    expect((await listTasks("sam", { view: "today" })).items).toEqual([]);
    const [membership] = await database.db
      .select()
      .from(projectMembers)
      .where(eq(projectMembers.memberUserId, ids.sam));
    expect(membership).toMatchObject({ state: "left" });
    expect((await sharing.listFriends(ids.sam)).friends[0]?.sharedProjects).toEqual([]);
    await join("sam");
  });

  it("blocks: removes the person from shared Projects and stops their invites", async () => {
    await sharing.block(ids.avery, as("sam"));
    expect((await listTasks("sam", { projectId })).items).toEqual([]);
    const link = await sharing.createInviteLink(projectId, as("avery"));
    await expect(sharing.previewInvite(link.token, ids.sam)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(sharing.inviteFriend(projectId, ids.sam, as("avery"))).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await sharing.listFriends(ids.sam)).blocked).toEqual([
      { displayName: "Avery", userId: ids.avery },
    ]);
    await expect(sharing.unblock(ids.avery, as("priya"))).rejects.toMatchObject({
      code: "not_found",
    });
    await sharing.unblock(ids.avery, as("sam"));
    expect((await sharing.listFriends(ids.sam)).friends).toEqual([]);
    await expect(sharing.block(ids.sam, as("sam"))).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("removes a friend without touching shared Projects", async () => {
    expect(
      (await sharing.listFriends(ids.priya)).friends.map((friend) => friend.displayName),
    ).toEqual(["Avery"]);
    await sharing.removeFriend(ids.avery, as("priya"));
    expect((await sharing.listFriends(ids.priya)).friends).toEqual([]);
    expect((await sharing.getSharedProject(projectId, ids.priya)).access).toBe("member");
    await expect(sharing.removeFriend(ids.avery, as("priya"))).rejects.toMatchObject({
      code: "not_found",
    });
  });

  async function raceFixture(name: string) {
    const projects = createTaskProjectService({
      db: database.db,
      now: () => clock,
      movePreviewSecret: "secret",
    });
    const { id } = await projects.create(
      createTaskProjectInputSchema.parse({ listId, name, idempotencyKey: crypto.randomUUID() }),
      as("avery"),
    );
    for (const who of ["sam", "priya"] as const) {
      const link = await sharing.createInviteLink(id, as("avery"));
      await sharing.acceptInvite({ token: link.token }, as(who));
    }
    const task = await createTask("avery", { projectId: id, title: "Still unassigned" });
    const state = async () => ({
      task: await database.db.select().from(reminders).where(eq(reminders.id, task.id)),
      audit: await database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.entityId, task.id))
        .orderBy(auditEvents.id),
    });
    return { projectId: id, task, state };
  }

  it.each(["complete", "update", "trash", "restore"] as const)(
    "rejects a guest %s when removal wins during the hierarchy wait",
    async (operation) => {
      const { projectId, task, state } = await raceFixture(`Queued ${operation}`);
      if (operation === "restore") await tasks.trash(task.id, {}, as("avery"));
      const before = await state();
      const { waiting } = await database.db.transaction(async (tx) => {
        await tx.select().from(taskProjects).where(eq(taskProjects.id, projectId)).for("update");
        const waiting = Promise.allSettled([
          operation === "update"
            ? tasks.update(task.id, { title: "Unauthorized edit" }, as("sam"))
            : tasks[operation](task.id, {}, as("sam")),
        ]);
        await waitForBlocked(tx);
        const holding = createSharingService({ db: tx, now: () => clock });
        await holding.removeMember(projectId, ids.sam, as("avery"));
        return { waiting };
      });
      expect(await waiting).toMatchObject([{ status: "rejected", reason: { code: "not_found" } }]);
      expect(await state()).toEqual(before);
    },
    30_000,
  );

  it.each(["actor", "target"] as const)(
    "refuses assignment when removal of the %s commits first",
    async (role) => {
      const { projectId, task, state } = await raceFixture(`Removed ${role}`);
      const before = await state();
      const { waiting } = await database.db.transaction(async (tx) => {
        const holding = createSharingService({ db: tx, now: () => clock });
        await holding.removeMember(projectId, role === "actor" ? ids.sam : ids.priya, as("avery"));
        const waiting = Promise.allSettled([
          sharing.assignTask(task.id, { assigneeUserId: ids.priya }, as("sam")),
        ]);
        await waitForBlocked(tx);
        return { waiting };
      });
      expect(await waiting).toMatchObject([
        {
          status: "rejected",
          reason:
            role === "actor" ? { code: "not_found" } : { details: { code: "assignee_not_member" } },
        },
      ]);
      expect(await state()).toEqual(before);
    },
    30_000,
  );

  it("releases the new assignment when removal commits second", async () => {
    const { projectId, task } = await raceFixture("Assigned first");
    const { waiting } = await database.db.transaction(async (tx) => {
      const holding = createSharingService({ db: tx, now: () => clock });
      await holding.assignTask(task.id, { assigneeUserId: ids.priya }, as("sam"));
      const waiting = Promise.allSettled([sharing.removeMember(projectId, ids.priya, as("avery"))]);
      await waitForBlocked(tx);
      return { waiting };
    });
    expect(await waiting).toMatchObject([{ status: "fulfilled" }]);
    expect(await tasks.get(task.id, ids.avery)).toMatchObject({
      assigneeUserId: null,
      scheduledAt: null,
      revision: task.revision + 2,
    });
  }, 30_000);
});
