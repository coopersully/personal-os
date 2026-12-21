import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  textInboundClaims,
  textingConnections,
  textMessages,
  textReplyBindings,
  users,
} from "@personal-os/database";
import type { FinanceDomainOutcome } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { encryptJson } from "./security.js";
import {
  createTextingRecoveryService,
  type FinanceSmsReceiptInspection,
  type FinanceSmsRecoveryCommand,
} from "./texting-recovery-service.js";
import {
  bindInboundReply,
  createTextReplyBindings,
  transitionReplyChild,
} from "./texting-reply-binding.js";

describe.sequential("Texting recovery receipt states", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture(children = 1, claimId?: string, claimCreatedAt?: Date) {
    const userId = randomUUID();
    const operationId = randomUUID();
    const work = {
      domain: "finances" as const,
      kind: "question" as const,
      id: randomUUID(),
      revision: "1",
      actionRevision: "1",
    };
    const anchor = Date.now();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Recovery",
      passwordHash: "unused",
    });
    const [connection] = await database.db
      .insert(textingConnections)
      .values({
        userId,
        encryptedPhoneNumber: encryptJson(
          { e164: "+12025550123" },
          Buffer.alloc(32, 7).toString("base64"),
        ),
        phoneFingerprint: randomUUID(),
        phoneLastFour: "0001",
        country: "US",
        state: "active",
        consentVersion: "test",
        verifiedAt: new Date(),
      })
      .returning();
    if (!connection) throw new Error("Missing connection");
    const [outbound] = await database.db
      .insert(textMessages)
      .values({
        userId,
        connectionId: connection.id,
        body: children === 1 ? "What was this transaction for?" : "1) Purpose? 2) Purpose?",
        direction: "outbound",
        status: "sent",
        providerMessageSid: randomUUID(),
        providerSubmittedAt: new Date(anchor - 30_000),
        occurredAt: new Date(anchor - 30_000),
        occurredAtSource: "nohmi",
      })
      .returning();
    const [inbound] = await database.db
      .insert(textMessages)
      .values({
        userId,
        connectionId: connection.id,
        body: children === 1 ? "1: Dinner with Sam" : "1: Dinner with Sam\n---\n2: Taxi",
        direction: "inbound",
        status: "delivered",
        providerMessageSid: randomUUID(),
        occurredAt: new Date(anchor + 30_000),
        occurredAtSource: "provider",
      })
      .returning();
    if (!outbound || !inbound) throw new Error("Missing message");
    const bindings = await database.db.transaction(async (tx) =>
      createTextReplyBindings(tx, userId, connection, outbound.id, [
        {
          outboundMessageId: outbound.id,
          itemNumber: 1,
          answerMode: "free_text",
          answerVocabulary: null,
          operationId,
          expiresAt: new Date(anchor + 3_600_000).toISOString(),
          work,
        },
        ...(children === 2
          ? [
              {
                outboundMessageId: outbound.id,
                itemNumber: 2,
                answerMode: "free_text" as const,
                answerVocabulary: null,
                operationId: randomUUID(),
                expiresAt: new Date(anchor + 3_600_000).toISOString(),
                work: { ...work, id: randomUUID() },
              },
            ]
          : []),
      ]),
    );
    const [binding, secondBinding] = bindings;
    if (!binding) throw new Error("Missing binding");
    await database.db.insert(textInboundClaims).values({
      id: claimId,
      userId,
      connectionId: connection.id,
      messageId: inbound.id,
      consentEpoch: connection.consentEpoch,
      createdAt: claimCreatedAt ?? new Date(anchor + 5_000),
    });
    expect((await bindInboundReply(database.db, userId, inbound.id, () => true)).state).toBe(
      "pending",
    );
    const command: FinanceSmsRecoveryCommand = {
      operationId,
      work,
      text: "Dinner with Sam",
      inboundMessageId: inbound.id,
      replyBindingId: binding.id,
    };
    return { userId, operationId, connection, inbound, binding, secondBinding, command };
  }

  type Inspect = FinanceSmsReceiptInspection | (() => FinanceSmsReceiptInspection);
  function recovery(
    inspect: Inspect,
    execute: () => Promise<FinanceDomainOutcome> = async () => {
      throw new Error("must not execute");
    },
  ) {
    let executions = 0;
    const service = createTextingRecoveryService({
      db: database.db,
      enabled: () => true,
      finance: {
        inspectSmsReceipt: async () => (typeof inspect === "function" ? inspect() : inspect),
        executeAnswer: async () => {
          executions += 1;
          return execute();
        },
      },
    });
    return { service, executions: () => executions };
  }

  const outcome = (
    f: Awaited<ReturnType<typeof fixture>>,
    state: FinanceDomainOutcome["state"],
    reasonCode: FinanceDomainOutcome["reasonCode"] = null,
  ): FinanceDomainOutcome => ({
    operationId: f.operationId,
    state,
    work: [f.command.work],
    resultRevision: null,
    reasonCode,
  });

  async function firstChild(service: ReturnType<typeof recovery>["service"], userId: string) {
    return (await service.runPage(userId, { limit: 10 })).claims[0]?.children[0];
  }

  it("keeps a started Finance receipt uncertain without executing again", async () => {
    const f = await fixture();
    const { service, executions } = recovery({ state: "incomplete", status: "started" });
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "uncertain",
      reason: "finance_receipt_started",
      terminal: false,
    });
    expect((await service.inspectClaim(f.userId, f.inbound.id))?.children[0]).toMatchObject({
      state: "uncertain",
      reason: "finance_receipt_started",
    });
    expect(executions()).toBe(0);
  });

  it("reports read-only claim status for each receipt state of a pending child", async () => {
    const f = await fixture();
    expect(await recovery({ state: "absent" }).service.inspectClaim(f.userId, randomUUID())).toBe(
      null,
    );
    const failing = recovery(() => {
      throw new Error("offline");
    });
    expect((await failing.service.inspectClaim(f.userId, f.inbound.id))?.children[0]).toMatchObject(
      { state: "uncertain", reason: "receipt_inspection_failed" },
    );
    const completed = recovery({ state: "completed", outcome: outcome(f, "accepted") });
    expect(
      (await completed.service.inspectClaim(f.userId, f.inbound.id))?.children[0],
    ).toMatchObject({ state: "uncertain", reason: "receipt_projection_pending" });
    const absent = recovery({ state: "absent" });
    expect((await absent.service.inspectClaim(f.userId, f.inbound.id))?.children[0]).toMatchObject({
      state: "uncertain",
      reason: "finance_receipt_absent",
      terminal: false,
    });
  });

  it("stays uncertain when Finance returns without a completed receipt", async () => {
    const f = await fixture();
    const { service, executions } = recovery({ state: "absent" }, async () =>
      outcome(f, "accepted"),
    );
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "uncertain",
      reason: "receipt_not_completed",
    });
    expect(executions()).toBe(1);
  });

  it("stays uncertain when Finance throws and leaves no receipt", async () => {
    const f = await fixture();
    const { service } = recovery({ state: "absent" }, async () => {
      throw new Error("connection reset");
    });
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "uncertain",
      reason: "answer_uncertain",
    });
  });

  it("does not settle a completed receipt that still needs input", async () => {
    const f = await fixture();
    const { service } = recovery({ state: "completed", outcome: outcome(f, "needs_input") });
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "uncertain",
      reason: "finance_needs_input",
      terminal: false,
    });
  });

  it("checks a blocked child's terminal receipt before reporting it", async () => {
    const f = await fixture();
    const blocked = recovery({ state: "completed", outcome: outcome(f, "blocked") });
    expect(await firstChild(blocked.service, f.userId)).toMatchObject({
      state: "blocked",
      reason: "finance_blocked",
      terminal: true,
    });
    const status = async (inspect: Inspect) =>
      (await recovery(inspect).service.inspectClaim(f.userId, f.inbound.id))?.children[0];
    expect(await status({ state: "completed", outcome: outcome(f, "blocked") })).toMatchObject({
      state: "blocked",
      reason: "finance_blocked",
      terminal: true,
    });
    expect(await status({ state: "absent" })).toMatchObject({
      reason: "terminal_receipt_missing",
    });
    expect(await status({ state: "incomplete", status: "failed" })).toMatchObject({
      reason: "finance_receipt_failed",
    });
    expect(
      await status(() => {
        throw new Error("offline");
      }),
    ).toMatchObject({ reason: "receipt_inspection_failed" });
    expect(await status({ state: "completed", outcome: outcome(f, "pending") })).toMatchObject({
      reason: "terminal_receipt_mismatch",
      terminal: false,
    });
  });

  it("does not execute while outbound delivery failed or is unconfirmed", async () => {
    const f = await fixture();
    const [binding] = await database.db
      .select()
      .from(textReplyBindings)
      .where(eq(textReplyBindings.id, f.binding.id));
    if (!binding) throw new Error("Missing binding");
    await database.db
      .update(textMessages)
      .set({ status: "unknown" })
      .where(eq(textMessages.id, binding.outboundMessageId));
    const { service, executions } = recovery({ state: "absent" });
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "waiting",
      reason: "delivery_unconfirmed",
    });
    await database.db
      .update(textMessages)
      .set({ status: "failed" })
      .where(eq(textMessages.id, binding.outboundMessageId));
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "blocked",
      reason: "delivery_failed",
    });
    expect(executions()).toBe(0);
  });

  it("reports a waiting child and restores it to pending before retrying Finance", async () => {
    const f = await fixture();
    expect(
      await transitionReplyChild(database.db, f.userId, f.binding.id, f.operationId, {
        state: "waiting",
        reasonCode: "delivery_unconfirmed",
      }),
    ).toBe(true);
    const { service, executions } = recovery({ state: "absent" }, async () =>
      outcome(f, "accepted"),
    );
    expect((await service.inspectClaim(f.userId, f.inbound.id))?.children[0]).toMatchObject({
      state: "waiting",
      reason: "delivery_unconfirmed",
      terminal: false,
    });
    expect(await firstChild(service, f.userId)).toMatchObject({
      state: "uncertain",
      reason: "receipt_not_completed",
    });
    expect(executions()).toBe(1);
    const [stored] = await database.db
      .select()
      .from(textReplyBindings)
      .where(eq(textReplyBindings.id, f.binding.id));
    expect(stored?.state).toBe("pending");
  });
});
