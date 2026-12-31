import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailboxes,
  mailMessages,
  mailThreads,
  migrateDatabase,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  type OpenDecisions,
  type TodayGlance,
  upsertManagedMailDecisionSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createApp, type PersonalOsApp } from "../app.js";
import { createMailService } from "../mail/service.js";
import type { Principal } from "../types.js";

// 10:00 in New York on December 7.
const current = new Date("2026-12-07T15:00:00.000Z");
let clock = current;

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Expected the Today fixture to exist.");
  return value;
}

describe.sequential("Today glance", () => {
  let container: StartedPostgreSqlContainer;
  let client: DatabaseClient;
  let app: PersonalOsApp;
  let mail: ReturnType<typeof createMailService>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    client = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(client.db, resolve("packages/database/migrations"));
    app = createApp({
      config: {
        mcpInternalSecret: "test-mcp-internal",
        allowedOrigins: ["https://app.example.com"],
        apiBaseUrl: "https://api.example.com",
        apiShutdownTimeoutMs: 105_000,
        appBaseUrl: "https://app.example.com",
        databaseUrl: container.getConnectionUri(),
        emailFrom: "",
        encryptionKey: Buffer.alloc(32, 1).toString("base64"),
        googleClientId: "",
        googleClientSecret: "",
        googleCalendarPushEnabled: false,
        googleCalendarWebhookUrl: "",
        googleGmailPubsubSubscription: "",
        googleGmailPubsubTopic: "",
        googleGmailPushAudience: "",
        googleGmailPushEnabled: false,
        googleGmailPushServiceAccount: "",
        googleRedirectUri: "https://api.example.com/v1/connectors/google/callback",
        logLevel: "info",
        port: 8787,
        plaidClientId: "",
        plaidEnvironment: "sandbox",
        plaidSecret: "",
        production: false,
        resendApiKey: "",
        sessionCookieName: "personal_os_session",
        sessionTtlDays: 30,
        trustProxy: true,
        xClientId: "",
        xClientSecret: "",
        xRedirectUri: "https://api.example.com/v1/x-bookmarks/callback",
      },
      db: client.db,
      email: { send: async () => undefined },
      now: () => clock,
    });
    mail = createMailService({
      db: client.db,
      gateway: { send: vi.fn(), update: vi.fn() },
      now: () => current,
      reviewSigningKey: "test",
    });
  }, 120_000);

  afterAll(async () => {
    await client?.close();
    await container?.stop();
  });

  async function register(name: string) {
    const response = await app.request("/v1/auth/register", {
      body: JSON.stringify({
        displayName: name,
        email: `${name}-${randomUUID()}@example.test`,
        password: "LocalTestOnly123!",
        planningTimezone: "America/New_York",
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { sessionToken: string; user: { id: string } };
    const session = { authorization: `Session ${body.sessionToken}` };
    return {
      session,
      userId: body.user.id,
      async token(scopes: string[]) {
        const created = await app.request("/v1/access-tokens", {
          body: JSON.stringify({ name: `${name} ${scopes.join(" ")}`, scopes }),
          headers: { ...session, "content-type": "application/json" },
          method: "POST",
        });
        expect(created.status).toBe(201);
        const token = ((await created.json()) as { token: { token: string } }).token.token;
        return { authorization: `Bearer ${token}` };
      },
      async createTask(title: string, dueAt: string) {
        const created = await app.request("/v1/tasks", {
          body: JSON.stringify({ dueAt, title }),
          headers: { ...session, "content-type": "application/json" },
          method: "POST",
        });
        expect(created.status).toBe(201);
        return ((await created.json()) as { task: { id: string } }).task.id;
      },
    };
  }

  async function readGlance(headers: Record<string, string>, timeZone?: string) {
    const query = timeZone ? `?timeZone=${encodeURIComponent(timeZone)}` : "";
    const response = await app.request(`/v1/today/glance${query}`, { headers });
    return { body: (await response.json()) as { glance: TodayGlance }, status: response.status };
  }

  const coverage = (glance: { sources: { workspace: string; coverage: string }[] }) =>
    Object.fromEntries(glance.sources.map((source) => [source.workspace, source.coverage]));

  describe("GET /v1/today/glance", () => {
    it("requires today:read", async () => {
      const owner = await register("scope-owner");
      const response = await readGlance(await owner.token(["tasks:read", "reminders:read"]));
      expect(response.status).toBe(403);
    });

    it("reports no_access for each workspace an agent token cannot read", async () => {
      const owner = await register("agent-owner");
      await owner.createTask("Pay the plumber", "2026-12-07T13:00:00.000Z");
      const mailOnly = await readGlance(await owner.token(["today:read", "mail:read"]));
      expect(mailOnly.status).toBe(200);
      expect(coverage(mailOnly.body.glance)).toEqual({
        calendar: "no_access",
        finances: "no_access",
        mail: "not_connected",
        tasks: "no_access",
      });
      expect(mailOnly.body.glance.needsYou).toEqual([]);
      expect(mailOnly.body.glance.verdict.kind).toBe("no_access");
      // An agent token is an agent: agent-only features stay on for it.
      expect(mailOnly.body.glance.agentConnected).toBe(true);

      const tasks = await readGlance(
        await owner.token(["today:read", "tasks:read", "reminders:read"]),
      );
      expect(coverage(tasks.body.glance).tasks).toBe("covered");
      expect(tasks.body.glance.needsYou.map((row) => row.title)).toEqual(["Pay the plumber"]);
    });

    it("never shows one person's records to another", async () => {
      const first = await register("isolation-first");
      const second = await register("isolation-second");
      await first.createTask("First's overdue task", "2026-12-07T12:00:00.000Z");
      await second.createTask("Second's overdue task", "2026-12-07T12:00:00.000Z");

      const firstGlance = await readGlance(first.session);
      const secondGlance = await readGlance(second.session);
      expect(firstGlance.status).toBe(200);
      const titles = (glance: { needsYou: { title: string }[] }) =>
        glance.needsYou.map((row) => row.title);
      expect(titles(firstGlance.body.glance)).toEqual(["First's overdue task"]);
      expect(titles(secondGlance.body.glance)).toEqual(["Second's overdue task"]);
      expect(firstGlance.body.glance.verdict).toMatchObject({ count: 1, kind: "needs_you" });
    });
  });

  describe("away from home", () => {
    afterEach(() => {
      clock = current;
    });
    const today = ({ needsYou, checklist }: TodayGlance) =>
      [...needsYou, ...checklist].map((row) => row.title).sort();

    it("splits tasks at the phone's midnight west of home", async () => {
      // 10 PM on December 24 in Los Angeles, already 1 AM on the 25th at home in New York.
      clock = new Date("2026-12-25T06:00:00.000Z");
      const owner = await register("west");
      await owner.createTask("Tonight", "2026-12-25T07:30:00.000Z");
      // Before and after home's next midnight, both on the phone's tomorrow.
      await owner.createTask("Tomorrow morning", "2026-12-25T18:00:00.000Z");
      await owner.createTask("Tomorrow night", "2026-12-26T06:00:00.000Z");
      const { glance } = (await readGlance(owner.session, "America/Los_Angeles")).body;
      expect(today(glance)).toEqual(["Tonight"]);
      expect(glance.tomorrow?.map((row) => row.title)).toEqual([
        "Tomorrow morning",
        "Tomorrow night",
      ]);
      const home = (await readGlance(owner.session)).body.glance;
      expect(today(home)).toEqual(["Tomorrow morning", "Tonight"]);
    });

    it("splits tasks at the phone's midnight east of home", async () => {
      // 9 AM on December 25 in Tokyo, still 7 PM on the 24th at home in New York.
      clock = new Date("2026-12-25T00:00:00.000Z");
      const owner = await register("east");
      await owner.createTask("Before home's midnight", "2026-12-25T04:00:00.000Z");
      await owner.createTask("After home's midnight", "2026-12-25T06:00:00.000Z");
      await owner.createTask("The day after", "2026-12-25T16:00:00.000Z");
      const { glance } = (await readGlance(owner.session, "Asia/Tokyo")).body;
      expect(today(glance)).toEqual(["After home's midnight", "Before home's midnight"]);
    });

    it("keeps a choice put off until tomorrow away on either clock", async () => {
      clock = new Date("2026-12-25T00:00:00.000Z");
      const owner = await register("deferred");
      const taskId = await owner.createTask("Draft talk", "2026-12-30T18:00:00.000Z");
      const id = randomUUID();
      await client.db.insert(workspaceScheduleProposals).values({
        id,
        userId: owner.userId,
        sourceId: taskId,
        workspace: "tasks",
        proposal: {
          id,
          sourceId: taskId,
          workspace: "tasks",
          expectedSourceRevision: "1",
          scheduledAt: "2026-12-28T18:00:00.000Z",
          previousAt: null,
          endsAt: null,
          timezone: "America/New_York",
          title: "Draft talk",
          reason: "Open slot",
          status: "pending",
        },
      });
      const agent = await owner.token(["today:read", "tasks:read", "reminders:read"]);
      const waiting = async (timeZone?: string) =>
        (await readGlance(agent, timeZone)).body.glance.needsYou.map((row) => row.title);
      expect(await waiting("Asia/Tokyo")).toEqual(["Draft talk"]);
      const headers = { ...owner.session, "content-type": "application/json" };
      const { date } = (await (
        await app.request("/v1/decisions/deferred", { headers })
      ).json()) as { date: string };
      const deferred = await app.request("/v1/decisions/deferred", {
        method: "PUT",
        headers,
        body: JSON.stringify({ workspace: "tasks", id, revision: "1", date }),
      });
      expect(deferred.ok).toBe(true);
      expect([date, await waiting("Asia/Tokyo"), await waiting()]).toEqual(["2026-12-24", [], []]);
    });
  });

  describe("GET /v1/decisions/open", () => {
    const read = async (headers: Record<string, string>) => {
      const response = await app.request("/v1/decisions/open", { headers });
      const { decisions } = (await response.json()) as { decisions?: OpenDecisions };
      return { status: response.status, workspaces: decisions?.workspaces ?? [] };
    };

    it("asks what each workspace asks, until it is put off, and only the person", async () => {
      const owner = await register("open-decisions");
      const quiet = await read(owner.session);
      expect(quiet.status).toBe(200);
      expect(quiet.workspaces).toEqual(
        ["mail", "finances", "calendar", "tasks"].map((workspace) => ({
          workspace,
          coverage: "covered",
          count: 0,
          front: null,
        })),
      );
      const taskId = await owner.createTask("Draft talk", "2026-12-10T18:00:00.000Z");
      const id = randomUUID();
      await client.db.insert(workspaceScheduleProposals).values({
        id,
        userId: owner.userId,
        sourceId: taskId,
        workspace: "tasks",
        proposal: {
          id,
          sourceId: taskId,
          workspace: "tasks",
          expectedSourceRevision: "1",
          scheduledAt: "2026-12-08T18:00:00.000Z",
          previousAt: null,
          endsAt: null,
          timezone: "America/New_York",
          title: "Draft talk",
          reason: "Open slot",
          status: "pending",
        },
      });
      const asked = (await read(owner.session)).workspaces.find((row) => row.count > 0);
      expect(asked).toEqual({
        workspace: "tasks",
        coverage: "covered",
        count: 1,
        front: {
          id: `time:${id}`,
          question: "Do “Draft talk” on Tuesday at 1:00?",
          detail: "Open slot",
          path: "/tasks/decisions",
        },
      });
      const other = await register("open-decisions-other");
      expect((await read(other.session)).workspaces.every((row) => row.count === 0)).toBe(true);
      expect((await read(await owner.token(["today:read", "tasks:read"]))).status).toBe(403);

      const put = await app.request("/v1/decisions/deferred", {
        method: "PUT",
        headers: { ...owner.session, "content-type": "application/json" },
        body: JSON.stringify({ workspace: "tasks", id, revision: "1", date: "2026-12-07" }),
      });
      expect(put.ok).toBe(true);
      expect((await read(owner.session)).workspaces.every((row) => row.count === 0)).toBe(true);
    });
  });

  describe("Mail's glance as Today reads it", () => {
    async function mailbox(principal: Principal) {
      const [account] = await client.db
        .insert(calendarAccounts)
        .values({
          email: `${principal.userId}@example.test`,
          label: "Mail",
          mailEnabled: true,
          provider: "google",
          userId: principal.userId,
        })
        .returning();
      await client.db.insert(mailboxes).values({
        accountId: required(account).id,
        name: "Inbox",
        provider: "google",
        remoteMailboxId: "inbox",
        role: "inbox",
        userId: principal.userId,
      });
      return required(account).id;
    }

    async function thread(
      principal: Principal,
      accountId: string,
      subject: string,
      receivedAt: Date,
    ) {
      const from = { address: "dana@example.com", name: "Dana" };
      const [row] = await client.db
        .insert(mailThreads)
        .values({
          accountId,
          bodyText: "Can you confirm?",
          from,
          provider: "google",
          receivedAt,
          remoteMailboxIds: ["inbox"],
          remoteThreadId: randomUUID(),
          snippet: "Can you confirm?",
          subject,
          unread: true,
          userId: principal.userId,
        })
        .returning();
      const [message] = await client.db
        .insert(mailMessages)
        .values({
          bodyText: "Can you confirm?",
          from,
          receivedAt,
          remoteMessageId: randomUUID(),
          threadId: required(row).id,
        })
        .returning();
      return { message: required(message), thread: required(row) };
    }

    async function card(
      principal: Principal,
      fixture: Awaited<ReturnType<typeof thread>>,
      title: string,
      deadlineAt?: string,
    ) {
      return mail.managed.upsert(
        principal,
        fixture.thread.id,
        upsertManagedMailDecisionSchema.parse({
          candidates: [
            {
              id: "yes",
              label: "Yes",
              segments: [
                { kind: "text", value: "Yes, " },
                { kind: "freeform", value: "" },
              ],
            },
          ],
          category: "reply",
          ...(deadlineAt ? { deadlineAt } : {}),
          evidence: "Dana asks for a reply",
          expectedVersion: 0,
          sourceMessageId: fixture.message.id,
          sourceThreadRevision: fixture.thread.updatedAt.toISOString(),
          summary: "Reply requested",
          title,
        }),
      );
    }

    it("lists the owner's threads oldest first with only the owner's open decision titles", async () => {
      const owner = await register("mail-owner");
      const other = await register("mail-other");
      const ownerPrincipal: Principal = {
        actorId: owner.userId,
        actorType: "user",
        scopes: new Set(["mail:read", "mail:write"]),
        userId: owner.userId,
      };
      const otherPrincipal: Principal = {
        ...ownerPrincipal,
        actorId: other.userId,
        userId: other.userId,
      };
      const ownerAccount = await mailbox(ownerPrincipal);
      const otherAccount = await mailbox(otherPrincipal);

      const open = await thread(
        ownerPrincipal,
        ownerAccount,
        "Invoice",
        new Date("2026-12-05T12:00:00Z"),
      );
      await card(ownerPrincipal, open, "Dana is waiting on the invoice");
      const snoozed = await thread(
        ownerPrincipal,
        ownerAccount,
        "Lease",
        new Date("2026-12-06T12:00:00Z"),
      );
      const snoozedCard = await card(ownerPrincipal, snoozed, "Lease renewal");
      await mail.managed.change(owner.userId, snoozed.thread.id, {
        action: "snooze",
        days: 3,
        expectedVersion: snoozedCard.version,
      });
      const plain = await thread(
        ownerPrincipal,
        ownerAccount,
        "Contract",
        new Date("2026-12-07T12:00:00Z"),
      );
      // Another person's open card on a thread with the same subject must not leak across.
      const foreign = await thread(
        otherPrincipal,
        otherAccount,
        "Contract",
        new Date("2026-12-04T12:00:00Z"),
      );
      await card(otherPrincipal, foreign, "Someone else's contract decision");

      const owned = await mail.glance(owner.userId);
      expect(owned.needsReply.map((row) => [row.threadId, row.subject, row.reason])).toEqual([
        [open.thread.id, "Invoice", "Dana is waiting on the invoice"],
        [snoozed.thread.id, "Lease", null],
        [plain.thread.id, "Contract", null],
      ]);
      expect(owned.needsReply[0]).toMatchObject({
        from: { address: "dana@example.com", name: "Dana" },
        waitingSince: "2026-12-05T12:00:00.000Z",
      });
      expect(owned.counts.needReply).toBe(3);
      expect((await mail.glance(other.userId)).needsReply.map((row) => row.threadId)).toEqual([
        foreign.thread.id,
      ]);
    });

    it("keeps the newest reply on the page for Today when its deadline is still ahead", async () => {
      const owner = await register("mail-deadline");
      const principal: Principal = {
        actorId: owner.userId,
        actorType: "user",
        scopes: new Set(["mail:read", "mail:write"]),
        userId: owner.userId,
      };
      const account = await mailbox(principal);
      for (let day = 1; day <= 6; day += 1)
        await thread(principal, account, `Older ${day}`, new Date(`2026-12-0${day}T09:00:00Z`));
      const deadlineAt = new Date(current.getTime() + 60 * 60_000).toISOString();
      const dated = await thread(principal, account, "Lease", new Date("2026-12-07T09:00:00Z"));
      await card(principal, dated, "Jo needs an answer", deadlineAt);

      expect((await mail.glance(owner.userId)).needsReply.map((row) => row.subject)).not.toContain(
        "Lease",
      );
      const today = (await mail.glance(owner.userId, {}, "deadline")).needsReply;
      expect(today).toHaveLength(6);
      expect(today[0]).toMatchObject({ subject: "Lease", deadlineAt });
      expect(today[1]).toMatchObject({ subject: "Older 1", deadlineAt: null });
    });
  });
});
