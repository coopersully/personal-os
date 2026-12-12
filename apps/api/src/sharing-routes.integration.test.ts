import { resolve } from "node:path";
import { type createApiClient as CreateApiClient, createApiClient } from "@personal-os/api-client";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import {
  createTaskInputSchema,
  createTaskListInputSchema,
  createTaskProjectInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createApp } from "./app.js";
import { createAuthService } from "./auth-service.js";
import { loadConfig } from "./config.js";

type Api = ReturnType<typeof CreateApiClient>;

/**
 * The sharing HTTP surface end to end through the typed client: every route, the human-only
 * social boundary, and the feature-access guard. Service rules are proven in
 * sharing-service.integration.test.ts; this proves the wiring.
 */
describe.sequential("sharing routes", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let avery: Api;
  let sam: Api;
  let priya: Api;
  let agent: Api;
  let ownerHost: Api;
  let memberHost: Api;
  let samId: string;
  let priyaId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
      REGISTRATION_MODE: "open",
    });
    const now = () => new Date("2026-12-10T15:00:00Z");
    const app = createApp({ config, db: database.db, now, log: () => {} });
    const auth = createAuthService({
      db: database.db,
      now,
      sessionTtlDays: 30,
      registrationMode: "open",
    });
    const fetch: typeof globalThis.fetch = async (input, init) =>
      app.request(new Request(input, init));
    const person = async (email: string, displayName: string) => {
      const session = await auth.register(
        { email, displayName, password: "FixtureOnly123!", planningTimezone: "America/New_York" },
        { ipAddress: null, userAgent: "test" },
      );
      return {
        id: session.user.id,
        api: createApiClient({ baseUrl: config.apiBaseUrl, sessionToken: session.token, fetch }),
      };
    };
    const a = await person("avery@example.com", "Avery");
    const s = await person("sam@example.com", "Sam");
    const p = await person("priya@example.com", "Priya");
    avery = a.api;
    sam = s.api;
    priya = p.api;
    samId = s.id;
    priyaId = p.id;
    const token = await auth.createAccessToken(a.id, {
      name: "Agent",
      scopes: ["tasks:read", "tasks:write"],
    });
    agent = createApiClient({ baseUrl: config.apiBaseUrl, token: token.token, fetch });
    async function tasksHost(id: string) {
      const grant = await auth.createAccessToken(id, {
        name: "Tasks host",
        scopes: ["tasks:read", "today:publish"],
      });
      return createApiClient({ baseUrl: config.apiBaseUrl, token: grant.token, fetch });
    }
    ownerHost = await tasksHost(a.id);
    memberHost = await tasksHost(s.id);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("invites, joins, assigns, befriends, removes, leaves and blocks over HTTP", async () => {
    const list = await avery.createTaskList(
      createTaskListInputSchema.parse({ name: "Home", idempotencyKey: crypto.randomUUID() }),
    );
    const project = await avery.createTaskProject(
      createTaskProjectInputSchema.parse({
        name: "Move",
        listId: list.id,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    expect(await avery.listSharedProjects()).toEqual([]);

    await expect(agent.createProjectInviteLink(project.id)).rejects.toMatchObject({ status: 403 });
    const link = await avery.createProjectInviteLink(project.id);
    expect(await sam.previewProjectInvite(link.token)).toMatchObject({ projectName: "Move" });
    const joined = await sam.acceptProjectInvite({ token: link.token });
    expect(joined).toMatchObject({ access: "member", name: "Move" });
    expect(await sam.getSharedProject(project.id)).toMatchObject({ id: project.id });

    const task = await sam.createTask(
      createTaskInputSchema.parse({
        title: "Book movers",
        listId: list.id,
        projectId: project.id,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    const assigned = await agent.assignTask(task.id, {
      assigneeUserId: samId,
      expectedRevision: task.revision,
    });
    expect(assigned).toMatchObject({ assigneeUserId: samId, createdByUserId: samId });

    // Neither member nor owner can move this member-created shared task to a private list.
    const stale = {
      kind: "stale" as const,
      id: crypto.randomUUID(),
      taskId: task.id,
      expectedSourceRevision: String(assigned.revision),
      reason: "Still wanted?",
    };
    for (const host of [ownerHost, memberHost]) {
      await expect(host.createTaskSuggestion(stale)).rejects.toMatchObject({ status: 409 });
    }
    await expect(
      memberHost.createScheduleProposal({
        workspace: "tasks",
        id: crypto.randomUUID(),
        sourceId: task.id,
        expectedSourceRevision: String(assigned.revision),
        scheduledAt: "2026-12-20T12:00:00Z",
        reason: "Plan the move",
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await sam.listTaskSuggestions()).toEqual([]);
    expect(await avery.listTaskSuggestions()).toEqual([]);

    const friends = await avery.listFriends();
    expect(friends.friends.map((friend) => friend.userId)).toEqual([samId]);

    // Priya is not a friend yet, so a direct invite needs a link first. A stranger reads as
    // not found, so invites can't be used to discover accounts.
    await expect(avery.inviteFriendToProject(project.id, priyaId)).rejects.toMatchObject({
      status: 404,
    });
    const second = await avery.createProjectInviteLink(project.id);
    await priya.acceptProjectInvite({ token: second.token });
    await priya.leaveSharedProject(project.id);
    const direct = await avery.inviteFriendToProject(project.id, priyaId);
    expect((await priya.listProjectInvites()).map((invite) => invite.id)).toEqual([direct.id]);
    await priya.declineProjectInvite(direct.id);
    const again = await avery.inviteFriendToProject(project.id, priyaId);
    await priya.acceptProjectInvite({ inviteId: again.id });
    const removed = await avery.removeProjectMember(project.id, priyaId);
    expect(removed.members.map((member) => member.userId)).not.toContain(priyaId);

    await sam.blockPerson((await avery.getSharedProject(project.id)).owner.userId);
    expect(await sam.listSharedProjects()).toEqual([]);
    const blocked = await sam.listFriends();
    expect(blocked.blocked).toHaveLength(1);
    await sam.unblockPerson(blocked.blocked[0]?.userId ?? "");
    expect((await sam.listFriends()).blocked).toEqual([]);
    await avery.removeFriend(priyaId);
    expect((await avery.listFriends()).friends.map((friend) => friend.userId)).not.toContain(
      priyaId,
    );
  });
});
