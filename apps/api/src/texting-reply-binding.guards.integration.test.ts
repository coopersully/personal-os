import { createHmac, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeSmsCompletions,
  migrateDatabase,
  textInboundClaims,
  textingConnections,
  textMessages,
  textReplyBindings,
  users,
} from "@personal-os/database";
import type { TextReplyBindingInput } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { encryptJson } from "./security.js";
import {
  bindInboundReply,
  createTextReplyBindings,
  expireOpenReplyBindings,
  transitionReplyChild,
} from "./texting-reply-binding.js";

const always = () => true;

describe.sequential("texting reply binding guards", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const encryptionKey = Buffer.alloc(32, 9).toString("base64");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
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
      displayName: "SMS",
      passwordHash: "unused",
    });
    return userId;
  }

  async function fixture(body = "1: Purpose") {
    const userId = await owner();
    const phone = `+1${userId.replaceAll("-", "").slice(0, 10)}`;
    const anchor = Date.now();
    const [connection] = await database.db
      .insert(textingConnections)
      .values({
        userId,
        encryptedPhoneNumber: encryptJson({ e164: phone }, encryptionKey),
        phoneFingerprint: createHmac("sha256", encryptionKey).update(phone).digest("hex"),
        phoneLastFour: "0001",
        country: "US",
        state: "active",
        consentVersion: "test",
        verifiedAt: new Date(),
      })
      .returning();
    if (!connection) throw new Error("No connection");
    const outboundAt = async () => {
      const [row] = await database.db
        .insert(textMessages)
        .values({
          userId,
          connectionId: connection.id,
          body: "1) Purpose?",
          direction: "outbound",
          status: "queued",
          providerMessageSid: randomUUID(),
          providerSubmittedAt: new Date(anchor - 60_000),
          occurredAt: new Date(),
          occurredAtSource: "nohmi",
        })
        .returning();
      if (!row) throw new Error("No outbound");
      return row;
    };
    const outbound = await outboundAt();
    const [inbound] = await database.db
      .insert(textMessages)
      .values({
        userId,
        connectionId: connection.id,
        body,
        direction: "inbound",
        status: "delivered",
        occurredAt: new Date(anchor + 30_000),
        occurredAtSource: "provider",
        providerMessageSid: randomUUID(),
      })
      .returning();
    if (!inbound) throw new Error("No inbound");
    const [claim] = await database.db
      .insert(textInboundClaims)
      .values({
        userId,
        connectionId: connection.id,
        messageId: inbound.id,
        consentEpoch: connection.consentEpoch,
        createdAt: new Date(anchor + 30_000),
      })
      .returning();
    if (!claim) throw new Error("No claim");
    return { userId, connection, outbound, inbound, claim, outboundAt };
  }

  function item(
    outboundMessageId: string,
    overrides: Partial<TextReplyBindingInput> = {},
  ): TextReplyBindingInput {
    return {
      outboundMessageId,
      itemNumber: 1,
      answerMode: "free_text",
      answerVocabulary: null,
      operationId: randomUUID(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      work: {
        domain: "finances",
        kind: "question",
        id: randomUUID(),
        revision: "1",
        actionRevision: "1",
      },
      ...overrides,
    };
  }

  async function bind(f: Awaited<ReturnType<typeof fixture>>, items: TextReplyBindingInput[]) {
    return database.db.transaction((tx) =>
      createTextReplyBindings(tx, f.userId, f.connection, f.outbound.id, items),
    );
  }

  it("rejects bindings without an active owner, an exact outbound message, or valid evidence", async () => {
    const f = await fixture();
    await expect(bind(f, [])).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      database.db.transaction((tx) =>
        createTextReplyBindings(tx, randomUUID(), f.connection, f.outbound.id, [
          item(f.outbound.id),
        ]),
      ),
    ).rejects.toThrow("active owner");
    await expect(
      database.db.transaction((tx) =>
        createTextReplyBindings(tx, f.userId, f.connection, f.inbound.id, [item(f.inbound.id)]),
      ),
    ).rejects.toThrow("exact outbound message");
    await expect(
      bind(f, [item(f.outbound.id), item(f.outbound.id, { itemNumber: 1 })]),
    ).rejects.toThrow("invalid or expired");
    await expect(
      bind(f, [item(f.outbound.id, { expiresAt: new Date(Date.now() - 1_000).toISOString() })]),
    ).rejects.toThrow("invalid or expired");
    await expect(
      bind(f, [
        item(f.outbound.id, {
          answerMode: "choices",
          answerVocabulary: ["Yes", "yes"],
        }),
      ]),
    ).rejects.toThrow("invalid or expired");
    expect(
      await database.db
        .select()
        .from(textReplyBindings)
        .where(eq(textReplyBindings.userId, f.userId)),
    ).toEqual([]);
  });

  it("reports a missing owner, message or reply claim as missing", async () => {
    const f = await fixture();
    expect(await bindInboundReply(database.db, randomUUID(), f.inbound.id, always)).toEqual({
      state: "unavailable",
      reason: "missing",
    });
    expect(await bindInboundReply(database.db, f.userId, f.outbound.id, always)).toEqual({
      state: "unavailable",
      reason: "missing",
    });
    expect(await bindInboundReply(database.db, f.userId, randomUUID(), always)).toEqual({
      state: "unavailable",
      reason: "missing",
    });
  });

  it("does not bind a reply that Finance already completed", async () => {
    const f = await fixture();
    await bind(f, [item(f.outbound.id)]);
    await database.db.insert(financeSmsCompletions).values({
      claimId: f.claim.id,
      userId: f.userId,
      connectionId: f.connection.id,
      disposition: "answer_received",
    });
    expect(await bindInboundReply(database.db, f.userId, f.inbound.id, always)).toEqual({
      state: "unavailable",
      reason: "unsupported",
    });
  });

  it("calls a reply ambiguous when open work spans several outbound messages", async () => {
    const f = await fixture();
    await bind(f, [item(f.outbound.id)]);
    const second = await f.outboundAt();
    await database.db.transaction((tx) =>
      createTextReplyBindings(tx, f.userId, f.connection, second.id, [
        item(second.id, { itemNumber: 2 }),
      ]),
    );
    expect(await bindInboundReply(database.db, f.userId, f.inbound.id, always)).toEqual({
      state: "unavailable",
      reason: "ambiguous",
    });
  });

  it("reports a failed outbound delivery as unavailable", async () => {
    const f = await fixture();
    await bind(f, [item(f.outbound.id)]);
    await database.db
      .update(textMessages)
      .set({ status: "failed" })
      .where(eq(textMessages.id, f.outbound.id));
    expect(await bindInboundReply(database.db, f.userId, f.inbound.id, always)).toEqual({
      state: "unavailable",
      reason: "delivery_failed",
    });
  });

  it("waits without attaching when texting is disabled before the answer is recorded", async () => {
    const f = await fixture();
    const [binding] = await bind(f, [item(f.outbound.id)]);
    if (!binding) throw new Error("Missing binding");
    let checks = 0;
    expect(
      await bindInboundReply(database.db, f.userId, f.inbound.id, () => {
        checks += 1;
        return checks < 2;
      }),
    ).toEqual({ state: "waiting", reason: "texting_disabled" });
    const [unchanged] = await database.db
      .select()
      .from(textReplyBindings)
      .where(eq(textReplyBindings.id, binding.id));
    expect(unchanged).toMatchObject({ state: "open", inboundClaimId: null });
  });

  it("returns already attached children sorted by item number", async () => {
    const f = await fixture("1: Dinner\n---\n2: Taxi");
    await bind(f, [item(f.outbound.id), item(f.outbound.id, { itemNumber: 2 })]);
    const first = await bindInboundReply(database.db, f.userId, f.inbound.id, always);
    expect(first).toMatchObject({
      state: "pending",
      children: [{ answer: "Dinner" }, { answer: "Taxi" }],
    });
    expect(await bindInboundReply(database.db, f.userId, f.inbound.id, always)).toEqual(first);
  });

  it("transitions only an attached child that still owns its operation", async () => {
    const f = await fixture();
    const [binding] = await bind(f, [item(f.outbound.id)]);
    if (!binding) throw new Error("Missing binding");
    const waiting = { state: "waiting" as const, reasonCode: "delivery_unconfirmed" };
    expect(
      await transitionReplyChild(
        database.db,
        randomUUID(),
        binding.id,
        binding.operationId,
        waiting,
      ),
    ).toBe(false);
    const lonely = await owner();
    expect(
      await transitionReplyChild(database.db, lonely, binding.id, binding.operationId, waiting),
    ).toBe(false);
    // Not attached to an inbound claim yet.
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, binding.operationId, waiting),
    ).toBe(false);
    expect((await bindInboundReply(database.db, f.userId, f.inbound.id, always)).state).toBe(
      "pending",
    );
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, randomUUID(), waiting),
    ).toBe(false);
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, binding.operationId, {
        state: "pending",
        reasonCode: "again",
      }),
    ).toBe(false);
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, binding.operationId, waiting),
    ).toBe(true);
    // Repeating the same outcome is an idempotent success.
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, binding.operationId, waiting),
    ).toBe(true);
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, binding.operationId, {
        state: "blocked",
        reasonCode: "work_changed",
      }),
    ).toBe(true);
    expect(
      await transitionReplyChild(database.db, f.userId, binding.id, binding.operationId, waiting),
    ).toBe(false);
    const [row] = await database.db
      .select()
      .from(textReplyBindings)
      .where(eq(textReplyBindings.id, binding.id));
    expect(row).toMatchObject({ state: "blocked", reasonCode: "work_changed" });
  });

  it("expires nothing for an unknown owner or an owner without texting", async () => {
    expect(await expireOpenReplyBindings(database.db, randomUUID())).toBe(0);
    expect(await expireOpenReplyBindings(database.db, await owner())).toBe(0);
  });
});
