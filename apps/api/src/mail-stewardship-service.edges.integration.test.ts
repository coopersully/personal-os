import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailRules,
  mailRuleWorkItems,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createMailStewardshipService } from "./mail-stewardship-service.js";
import type { Principal } from "./types.js";

describe.sequential("mail stewardship edge cases", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let now = new Date("2026-04-01T12:00:00.000Z");
  let service: ReturnType<typeof createMailStewardshipService>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    service = createMailStewardshipService({ db: database.db, now: () => now });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function owner() {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Mail owner",
        email: `${randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("User fixture was not created.");
    const principal: Principal = {
      actorId: user.id,
      actorType: "user",
      scopes: new Set(),
      userId: user.id,
    };
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Mail account",
        lastSyncedAt: now,
        mailEnabled: true,
        provider: "google",
        providerAccountId: randomUUID(),
        syncStatus: "idle",
        userId: user.id,
      })
      .returning();
    if (!account) throw new Error("Account fixture was not created.");
    const [thread] = await database.db
      .insert(mailThreads)
      .values({
        accountId: account.id,
        bodyText: "Body",
        from: { address: "sender@example.com", name: "Sender" },
        provider: "google",
        receivedAt: now,
        remoteThreadId: randomUUID(),
        snippet: "Snippet",
        subject: "Subject",
        updatedAt: now,
        userId: user.id,
      })
      .returning();
    if (!thread) throw new Error("Thread fixture was not created.");
    return { principal, userId: user.id, thread };
  }
  const reply = (revision: string) => ({
    dueAt: null,
    goalIds: [],
    kind: "reply" as const,
    nextReviewAt: null,
    owner: { kind: "user" as const },
    rationale: "A reply is owed.",
    sourceMessageId: null,
    sourceThreadRevision: revision,
  });

  it("treats a deleted conversation as missing for obligations and dispositions", async () => {
    const f = await owner();
    const revision = f.thread.updatedAt.toISOString();
    await database.db
      .update(mailThreads)
      .set({ deletedAt: now })
      .where(eq(mailThreads.id, f.thread.id));
    await expect(
      service.createObligation(f.userId, f.thread.id, reply(revision), {
        principal: f.principal,
        requestId: "deleted-obligation",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.setDisposition(
        f.userId,
        f.thread.id,
        { disposition: "active", expectedThreadUpdatedAt: revision, rationale: "Still open." },
        { principal: f.principal, requestId: "deleted-disposition" },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("reports when an agent last saw the conversation", async () => {
    const f = await owner();
    const seen = new Date("2026-04-01T11:30:00.000Z");
    await database.db
      .update(mailThreads)
      .set({ agentSeenAt: seen })
      .where(eq(mailThreads.id, f.thread.id));
    await expect(service.getThreadStewardship(f.userId, f.thread.id)).resolves.toMatchObject({
      agentSeenAt: seen.toISOString(),
      obligations: [],
      disposition: null,
    });
  });

  it("assesses every open reply obligation from the earliest revision it was owed", async () => {
    const f = await owner();
    const first = await service.createObligation(
      f.userId,
      f.thread.id,
      reply(f.thread.updatedAt.toISOString()),
      { principal: f.principal, requestId: "first-reply" },
    );
    const later = new Date(now.getTime() + 60_000);
    await database.db
      .update(mailThreads)
      .set({ updatedAt: later })
      .where(eq(mailThreads.id, f.thread.id));
    const second = await service.createObligation(
      f.userId,
      f.thread.id,
      { ...reply(later.toISOString()), rationale: "Another reply is owed." },
      { principal: f.principal, requestId: "second-reply" },
    );
    now = new Date(later.getTime() + 60_000);
    const snapshot = await service.snapshot(f.userId, { type: "all_outstanding" });
    const thread = snapshot.threads.find((candidate) => candidate.id === f.thread.id);
    expect(thread?.obligations.map((obligation) => obligation.id).sort()).toEqual(
      [first.id, second.id].sort(),
    );
  });

  it("counts provider effects that are queued, claimed, awaiting reconciliation or finished", async () => {
    const f = await owner();
    const [rule] = await database.db
      .insert(mailRules)
      .values({ name: "Archive receipts", userId: f.userId })
      .returning();
    if (!rule) throw new Error("Mail rule fixture was not created.");
    const statuses = [
      { status: "pending" as const },
      {
        status: "claimed" as const,
        claimId: randomUUID(),
        claimedAt: now,
        claimMode: "execute" as const,
      },
      { status: "reconcile" as const },
      { status: "reconcile" as const },
      { status: "succeeded" as const, completedAt: now },
    ];
    await database.db.insert(mailRuleWorkItems).values(
      statuses.map((state, index) => ({
        accountId: f.thread.accountId,
        action: { afterDays: 0, mailboxId: null, type: "archive" as const },
        actionFingerprint: String(index).repeat(64),
        dueAt: now,
        nextAttemptAt: now,
        profileVersion: 1,
        remoteThreadId: f.thread.remoteThreadId,
        ruleId: rule.id,
        ruleVersion: rule.version,
        sourceUpdatedAt: now,
        threadId: f.thread.id,
        userId: f.userId,
        ...state,
      })),
    );
    const snapshot = await service.snapshot(f.userId, { type: "all_outstanding" });
    expect(snapshot.effectCounts).toEqual({ failed: 0, pending: 2, reconcile: 2 });
  });
});
