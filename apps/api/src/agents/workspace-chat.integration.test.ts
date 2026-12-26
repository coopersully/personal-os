import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  reminders,
  taskLists,
  users,
  workspaceChatMessages,
} from "@personal-os/database";
import { coordinatorHostScopes, type SpecialistWorkspace } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createTasksAgentHostService } from "../tasks/agent-service.js";
import type { Principal } from "../types.js";
import type { CoordinatorChannelAccess } from "./coordinator-channel-access.js";
import { createCoordinatorHostService } from "./coordinator-host-service.js";
import { workspaceChat } from "./workspace-chat.js";

describe.sequential("workspace chat channel", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    await database.db.execute(sql`CREATE TABLE fixture_channel_sources (
      attempt_id uuid PRIMARY KEY, owner_id uuid, intent_id uuid, sources jsonb NOT NULL)`);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function owner() {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Chat",
      passwordHash: "unused",
    });
    return userId;
  }

  const run = <T>(
    userId: string,
    workspace: SpecialistWorkspace,
    work: (chat: ReturnType<typeof workspaceChat>) => Promise<T>,
  ) => database.db.transaction((tx) => work(workspaceChat(tx, userId, workspace)));

  it("accepts an identical resend and rejects a different body for the same message ID", async () => {
    const userId = await owner();
    const id = randomUUID();
    expect(await run(userId, "calendar", (chat) => chat.send(id, "Move lunch"))).toEqual({
      id,
      created: true,
    });
    expect(await run(userId, "calendar", (chat) => chat.send(id, "Move lunch"))).toEqual({
      id,
      created: false,
    });
    await expect(run(userId, "calendar", (chat) => chat.send(id, "Cancel lunch"))).rejects.toThrow(
      "already has a different message",
    );
  });

  it("refuses replies to unknown, reassigned or expired deliveries", async () => {
    const userId = await owner();
    const host = randomUUID();
    const id = randomUUID();
    const at = new Date();
    await run(userId, "tasks", (chat) => chat.send(id, "Plan week"));
    await expect(
      run(userId, "tasks", (chat) => chat.reply(host, randomUUID(), randomUUID(), "Done", at)),
    ).rejects.toThrow("Queued message not found");
    const [claimed] = await run(userId, "tasks", (chat) => chat.claim(host, at));
    if (!claimed) throw new Error("Nothing claimed");
    expect(claimed).toMatchObject({ id, text: "Plan week" });
    await expect(
      run(userId, "tasks", (chat) => chat.reply(randomUUID(), claimed.deliveryId, id, "Done", at)),
    ).rejects.toThrow("no longer assigned");
    await expect(
      run(userId, "tasks", (chat) =>
        chat.reply(host, claimed.deliveryId, id, "Done", new Date(at.getTime() + 121_000)),
      ),
    ).rejects.toThrow("delivery expired");
    const reply = await run(userId, "tasks", (chat) =>
      chat.reply(host, claimed.deliveryId, id, "Done", at),
    );
    expect(reply?.id).toEqual(expect.any(String));
    expect(
      await run(userId, "tasks", (chat) => chat.reply(host, claimed.deliveryId, id, "Done", at)),
    ).toEqual({ id: reply?.id });
    await expect(
      run(userId, "tasks", (chat) => chat.reply(host, claimed.deliveryId, id, "Other", at)),
    ).rejects.toThrow("already has a reply");
    expect(await run(userId, "tasks", (chat) => chat.claim(host, at))).toEqual([]);
    expect(await run(userId, "tasks", (chat) => chat.recent())).toEqual([
      { id, text: "Plan week", replyTo: null, authorKind: "person" },
      {
        id: reply?.id,
        text: "Done",
        replyTo: id,
        authorKind: "agent",
        author: "tasks",
        answeredBy: null,
      },
    ]);
  });

  it("pages history from a cursor and rejects an unknown cursor", async () => {
    const userId = await owner();
    await run(userId, "finances", async (chat) => {
      for (let index = 0; index < 62; index += 1) await chat.send(randomUUID(), `Message ${index}`);
    });
    const first = await run(userId, "finances", (chat) => chat.history());
    expect(first).toMatchObject({ ready: true, queued: 62 });
    expect(first.messages).toHaveLength(60);
    expect(first.messages.every((message) => message.direction === "inbound")).toBe(true);
    expect(first.before).toBe(first.messages[0]?.id);
    const older = await run(userId, "finances", (chat) => chat.history(first.before ?? undefined));
    expect(older.before).toBeNull();
    expect(older.messages).toHaveLength(2);
    expect(
      new Set([...first.messages, ...older.messages].map((message) => message.text)).size,
    ).toBe(62);
    await expect(run(userId, "finances", (chat) => chat.history(randomUUID()))).rejects.toThrow(
      "Chat message not found",
    );
  });

  async function coordinator() {
    const userId = await owner();
    const db = database.db;
    const actorId = randomUUID();
    const connectionId = randomUUID();
    await db.insert(accessTokens).values({
      id: actorId,
      name: "Coordinator",
      tokenHash: randomUUID(),
      userId,
      scopes: [...coordinatorHostScopes],
      authorizationConnectionId: connectionId,
    });
    const principal: Principal = {
      userId,
      actorId,
      actorType: "agent",
      scopes: new Set(coordinatorHostScopes),
      authorizationConnectionId: connectionId,
    };
    const [inbox] = await db.select().from(taskLists).where(eq(taskLists.userId, userId));
    if (!inbox) throw new Error("Missing fixture inbox");
    const taskId = randomUUID(),
      excludedId = randomUUID();
    await db.insert(reminders).values(
      [taskId, excludedId].map((id) => ({
        id,
        userId,
        kind: "task" as const,
        title: id === taskId ? "Renew passport" : "Excluded task",
        taskRevision: 1,
        taskLifecycle: "open" as const,
        taskListId: inbox.id,
      })),
    );
    const now = vi.fn(() => new Date("2026-12-18T12:00:00Z"));
    const input = {
      hostSurface: "codex_desktop",
      hostAutomationId: "hourly",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
      },
      nextExpectedAt: "2026-12-18T13:00:00Z",
    } as const;
    const service = createCoordinatorHostService(db, now);
    const { schedule } = await service.register(principal, input, randomUUID());
    const grant: NonNullable<Awaited<ReturnType<CoordinatorChannelAccess["resolve"]>>> = {
      entitlements: { userId, revision: 1, workspaces: ["tasks"] },
      actorId,
      connectionId,
      revision: 1,
      tasks: [{ id: taskId, revision: 1 }],
      expiresAt: null,
    };
    const storeManifest: CoordinatorChannelAccess["storeManifest"] = async (tx, manifest) => {
      await tx.execute(sql`INSERT INTO fixture_channel_sources VALUES (
        ${manifest.attemptId},${manifest.userId},${manifest.intentId},${JSON.stringify(manifest.sources)}::jsonb)`);
    };
    const recordDisclosure = vi.fn<CoordinatorChannelAccess["recordDisclosure"]>(
      async (tx, actor, receipt) => {
        await tx.insert(auditEvents).values({
          id: receipt.attemptId,
          action: receipt.operation,
          actorId: actor.actorId,
          actorType: actor.actorType,
          userId: actor.userId,
          requestId: receipt.intentId,
          entityId: randomUUID(),
          entityType: "disclosure",
          after: { ...receipt, cutoff: receipt.cutoff.toISOString() },
        });
      },
    );
    const load = (
      resolve?: CoordinatorChannelAccess["resolve"],
      requestId: string = randomUUID(),
    ) =>
      createCoordinatorHostService(
        db,
        now,
        resolve ? { resolve, recordDisclosure, storeManifest } : undefined,
      ).load(
        principal,
        {
          scheduleId: schedule.id,
          expectedVersion: schedule.version,
          nextExpectedAt: "2026-12-18T14:00:00Z",
        },
        requestId,
      );
    return {
      userId,
      taskId,
      excludedId,
      principal,
      load,
      grant,
      schedule,
      service,
      input,
      recordDisclosure,
      now,
    };
  }

  async function manifests(userId: string) {
    return (
      await database.db.execute<{ attempt_id: string; intent_id: string; sources: unknown[] }>(sql`
      SELECT attempt_id,intent_id,sources FROM fixture_channel_sources WHERE owner_id=${userId}
    `)
    ).rows;
  }

  async function checkDenials(principal: Principal, count: number) {
    const reads = (
      await database.db.select().from(auditEvents).where(eq(auditEvents.actorId, principal.actorId))
    ).filter((row) => row.action !== "coordinator.host.register");
    expect(reads).toHaveLength(count);
    expect(new Set(reads.map((row) => row.requestId)).size).toBe(count);
    for (const row of reads) {
      expect(row).toMatchObject({
        entityType: "disclosure",
        after: {
          outcome: "denied",
          fields: [],
          recordIds: [],
          scopeRevision: "denied",
          cutoff: "2026-12-18T12:00:00.000Z",
        },
      });
      expect(row.after).not.toHaveProperty("resultDigest");
    }
    expect(await manifests(principal.userId)).toEqual([]);
  }

  it("intersects Tasks access before selecting eight summaries without reading untrusted channel text", async () => {
    const { userId, taskId, excludedId, grant, load, principal, schedule, now } =
      await coordinator();
    const id = randomUUID();
    const task = { kind: "task", id: taskId },
      excluded = { kind: "task", id: excludedId };
    const post = {
      userId,
      workspace: "tasks",
      authorKind: "agent" as const,
      body: "Private channel text",
      createdAt: new Date("2026-11-30"),
      recordRefs: [task],
    };
    await database.db
      .insert(workspaceChatMessages)
      .values([
        { ...post, id, createdAt: new Date("2026-12-01") },
        { ...post, workspace: "mail" },
        { ...post, createdAt: new Date("2026-12-19") },
        { ...post, userId: await owner() },
        { ...post, authorKind: "person" },
        ...[
          [],
          [excluded],
          [task, excluded],
          [{ kind: "unknown", id: taskId }],
          [task, { kind: "mail_message", id: randomUUID() }],
          [{ kind: "reminder", id: taskId }],
          [{ kind: "task", id: randomUUID() }],
          [{ ...task, note: "private" }],
        ].map((recordRefs) => ({ ...post, recordRefs, createdAt: new Date("2026-12-02") })),
      ]);
    const requestId = "untrusted request text";
    const loaded = await load(async () => grant, requestId);
    expect(loaded.channels).toEqual([
      {
        workspace: "tasks",
        messages: [
          {
            id,
            authorKind: "agent",
            author: "tasks",
            answeredBy: null,
            text: "Renew passport",
            truncated: false,
          },
        ],
      },
    ]);
    // Possession of an authorized summary ID does not identify a Tasks host or a delivery.
    await expect(
      createTasksAgentHostService(database.db, now).hostChat(
        principal,
        {
          scheduleId: schedule.id,
          expectedVersion: schedule.version,
        },
        { deliveryId: randomUUID(), messageId: id, text: "Read this" },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    const receipts = (
      await database.db.select().from(auditEvents).where(eq(auditEvents.actorId, grant.actorId))
    ).filter(
      (row) =>
        row.entityType === "disclosure" || row.action === "coordinator.host.instructions_loaded",
    );
    expect(receipts).toHaveLength(2);
    expect(new Set(receipts.map((row) => row.requestId)).size).toBe(1);
    const receipt = receipts.find((row) => row.entityType === "disclosure");
    const sources = [{ recordId: id, kind: "task", id: taskId, revision: 1, fields: ["title"] }];
    expect(await manifests(userId)).toEqual([
      { attempt_id: receipt?.id, intent_id: receipt?.requestId, sources },
    ]);
    expect(receipt).toMatchObject({
      userId,
      actorId: grant.actorId,
      after: {
        outcome: "allowed",
        recordIds: [],
        fields: ["title"],
        resultDigest: createHash("sha256")
          .update(JSON.stringify({ channels: loaded.channels, sources }))
          .digest("hex"),
      },
    });
    for (const hidden of [
      requestId,
      id,
      taskId,
      excludedId,
      post.body,
      "Renew passport",
      "Excluded task",
    ])
      expect(JSON.stringify(receipts)).not.toContain(hidden);
    expect(
      await load(async () => ({ ...grant, tasks: [{ id: taskId, revision: 2 }] })),
    ).toMatchObject({
      channels: [{ workspace: "tasks", messages: [] }],
    });
    expect(await load(async () => ({ ...grant, tasks: [] }))).toMatchObject({
      channels: [{ workspace: "tasks", messages: [] }],
    });
    expect((await manifests(userId)).filter((row) => row.sources.length === 0)).toHaveLength(2);
    await database.db.update(reminders).set({ taskRevision: 2 }).where(eq(reminders.id, taskId));
    const revised = await load(async () => ({ ...grant, tasks: [{ id: taskId, revision: 2 }] }));
    expect(revised.channels).toEqual(loaded.channels);
    expect((await manifests(userId)).map((row) => row.sources)).toContainEqual([
      { ...sources[0], revision: 2 },
    ]);
    expect(
      (await load()).channels?.find((channel) => channel.workspace === "tasks")?.messages,
    ).toHaveLength(8);
  });

  it("keeps the read cutoff when recording fails or the grant or token expires", async () => {
    const { grant, load, principal, taskId, recordDisclosure, now } = await coordinator();
    await database.db.insert(workspaceChatMessages).values({
      userId: principal.userId,
      workspace: "tasks",
      authorKind: "agent",
      body: "Private text",
      recordRefs: [{ kind: "task", id: taskId }],
      createdAt: new Date("2026-12-01"),
    });
    const requestId = randomUUID();
    recordDisclosure.mockRejectedValueOnce(new Error("Recorder unavailable"));
    await expect(load(async () => grant, requestId)).rejects.toThrow("Recorder unavailable");
    recordDisclosure.mockRejectedValueOnce(new Error("Denial recorder unavailable"));
    await expect(load(async () => null, requestId)).rejects.toThrow("Denial recorder unavailable");
    await checkDenials(principal, 0);

    // This token has no expiry. Only the source grant expires while its receipt is staged.
    const write = recordDisclosure.getMockImplementation();
    if (!write) throw new Error("Missing receipt writer");
    const deadline = new Date("2026-12-18T12:01:00Z");
    recordDisclosure.mockImplementationOnce(async (tx, actor, receipt) => {
      expect(receipt.outcome).toBe("allowed");
      await write(tx, actor, receipt);
      now.mockReturnValue(deadline);
    });
    await expect(load(async () => ({ ...grant, expiresAt: deadline }))).rejects.toMatchObject({
      code: "forbidden",
    });
    await checkDenials(principal, 1);
    now.mockReturnValue(new Date("2026-12-18T12:00:00Z"));
    await expect(load(async () => ({ ...grant, expiresAt: now() }))).rejects.toMatchObject({
      code: "forbidden",
    });
    await checkDenials(principal, 2);

    // An unrestricted source deadline cannot prolong the token.
    await database.db
      .update(accessTokens)
      .set({ expiresAt: new Date("2026-12-18T12:01:00Z") })
      .where(eq(accessTokens.id, principal.actorId));
    await expect(
      load(async (_tx, _principal, phase) => {
        if (phase === "lock") now.mockReturnValue(new Date("2026-12-18T12:01:00Z"));
        return grant;
      }, requestId),
    ).rejects.toMatchObject({ code: "forbidden" });
    await checkDenials(principal, 3);
  });

  it("rolls back a revoked or changed projection and keeps coordinator registration exact", async () => {
    const { grant, load, principal, service, input, schedule } = await coordinator();
    const requestId = randomUUID();
    await expect(load(async () => null)).rejects.toMatchObject({ code: "forbidden" });
    await checkDenials(principal, 1);
    await expect(
      load(async () => ({
        ...grant,
        entitlements: { ...grant.entitlements, workspaces: ["mail"] },
      })),
    ).rejects.toMatchObject({ code: "forbidden" });
    const revoked = vi
      .fn<CoordinatorChannelAccess["resolve"]>()
      .mockResolvedValueOnce(grant)
      .mockResolvedValue(null);
    await expect(load(revoked, requestId)).rejects.toMatchObject({ code: "forbidden" });
    expect(revoked.mock.calls.map((call) => call[2])).toEqual(["read", "lock"]);
    await checkDenials(principal, 3);
    const [saved] = await database.db
      .select()
      .from(automationHostSchedules)
      .where(eq(automationHostSchedules.id, schedule.id));
    expect(saved?.schedule.lastObservedAt).toBeNull();
    for (const changed of [
      { ...grant, actorId: randomUUID() },
      { ...grant, connectionId: randomUUID() },
      { ...grant, entitlements: { ...grant.entitlements, userId: randomUUID() } },
      { ...grant, entitlements: { ...grant.entitlements, workspaces: [] } },
      { ...grant, revision: 2 },
      { ...grant, tasks: [] },
    ]) {
      await expect(
        load(async (_tx, _principal, phase) => (phase === "read" ? grant : changed)),
      ).rejects.toMatchObject({ code: "forbidden" });
    }
    await checkDenials(principal, 9);
    await expect(
      service.register(
        { ...principal, scopes: new Set(["tasks:read", "today:read"]) },
        input,
        randomUUID(),
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
