import { createHmac } from "node:crypto";
import { resolve } from "node:path";
import type { TwilioConnector } from "@personal-os/connectors";
import {
  automationHostSchedules,
  createDatabaseClient,
  type DatabaseClient,
  financeSmsCompletions,
  migrateDatabase,
  notificationPreferences,
  textInboundClaims,
  textingAgentQueue,
  textingAgentSettings,
  textingConnections,
  textMessages,
  textReplyBindings,
  users,
} from "@personal-os/database";
import { defaultNotificationPreferences, textingConsentVersion } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceSmsAcknowledgementDispatcher } from "../finance/sms-acknowledgement.js";
import { createFinanceSmsContextDispatcher } from "../finance/sms-context-dispatcher.js";
import { encryptJson } from "../security.js";
import { createTextingRecoveryService } from "./recovery-service.js";
import { bindInboundReply } from "./reply-binding.js";
import { createTextingService } from "./service.js";

describe.sequential("general SMS and Finance reply admission", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const encryptionKey = Buffer.alloc(32, 8).toString("base64");
  let sequence = 200;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture(enabled = true) {
    const userId = crypto.randomUUID(),
      connectionId = crypto.randomUUID(),
      scheduleId = crypto.randomUUID();
    const phone = `+12125550${sequence++}`;
    // Claims and expiry sweeps use the database clock. Keep live bindings on either side of it.
    let current = new Date(Date.now() - 3_600_000);
    const now = () => current;
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Routing fixture",
      planningTimezone: "America/New_York",
      passwordHash: "unused",
    });
    await database.db.insert(textingConnections).values({
      id: connectionId,
      userId,
      encryptedPhoneNumber: encryptJson({ e164: phone }, encryptionKey),
      phoneFingerprint: createHmac("sha256", encryptionKey).update(phone).digest("hex"),
      phoneLastFour: phone.slice(-4),
      country: "US",
      consentVersion: textingConsentVersion,
      verifiedAt: now(),
    });
    if (enabled) {
      await database.db.insert(automationHostSchedules).values({
        id: scheduleId,
        userId,
        authorizationConnectionId: crypto.randomUUID(),
        schedule: {
          id: scheduleId,
          tenantAuthorizationConnectionId: crypto.randomUUID(),
          label: "Routing fixture",
          effectiveScopes: ["finances:maintain"],
          version: 1,
          createdAt: now().toISOString(),
          updatedAt: now().toISOString(),
          lastObservedAt: null,
          hostSurface: "claude_code_routine",
          hostAutomationId: "trig_12345678901",
          trigger: { type: "event", expectedMaximumLatencyMinutes: 5 },
          state: "active",
          nextExpectedAt: null,
        },
      });
      await database.db.insert(textingAgentSettings).values({ userId, scheduleId });
    }
    const twilio: TwilioConnector = {
      startVerification: vi.fn(async () => ({
        sid: `VE${crypto.randomUUID()}`,
        status: "pending",
      })),
      checkVerification: vi.fn(async () => "approved" as const),
      getMessageOccurredAt: vi.fn(async () => now()),
      sendMessage: vi.fn(async () => ({
        sid: `SM${crypto.randomUUID()}`,
        status: "queued",
        dateCreated: now(),
      })),
      validateWebhook: () => true,
    };
    const service = createTextingService({
      db: database.db,
      now,
      enabled: true,
      encryptionKey,
      apiBaseUrl: "https://api.example.test",
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    const inbound = async (body: string, sid = `SM${crypto.randomUUID()}`) => {
      current = new Date(current.getTime() + 1000);
      await service.inbound({
        From: phone,
        To: "+18885550100",
        MessageSid: sid,
        Body: body,
      });
    };
    async function questions(
      modes: ("choices" | "free_text")[],
      submitted = true,
      lifetimes: number[] = [],
      vocabulary: string[] = ["yes", "no"],
    ) {
      const [outbound] = await database.db
        .insert(textMessages)
        .values({
          userId,
          connectionId,
          direction: "outbound",
          status: "sent",
          body: "Finance questions",
          occurredAt: now(),
          occurredAtSource: "nohmi",
          ...(submitted
            ? { providerMessageSid: `SM${crypto.randomUUID()}`, providerSubmittedAt: now() }
            : {}),
        })
        .returning();
      if (!outbound) throw new Error("Missing message");
      for (const [index, answerMode] of modes.entries())
        await database.db.insert(textReplyBindings).values({
          userId,
          connectionId,
          outboundMessageId: outbound.id,
          consentEpoch: 1,
          itemNumber: index + 1,
          workKind: "question",
          workId: crypto.randomUUID(),
          workRevision: "1",
          actionRevision: "1",
          answerMode,
          answerVocabulary: answerMode === "choices" ? vocabulary : null,
          expiresAt: new Date(current.getTime() + (lifetimes[index] ?? 7_200_000)),
          operationId: crypto.randomUUID(),
          createdAt: now(),
          updatedAt: now(),
        });
    }
    const queue = () =>
      database.db.select().from(textingAgentQueue).where(eq(textingAgentQueue.userId, userId));
    async function legacyReply() {
      const [claim] = await database.db
        .select()
        .from(textInboundClaims)
        .where(eq(textInboundClaims.userId, userId));
      if (!claim) throw new Error("Missing claim");
      return bindInboundReply(database.db, userId, claim.messageId, () => true, now());
    }
    async function historical(body: string, replyToMessageIds: string[] = []) {
      const [message] = await database.db
        .insert(textMessages)
        .values({
          userId,
          connectionId,
          body,
          replyToMessageIds,
          direction: "inbound",
          status: "delivered",
          occurredAt: new Date(current.getTime() + 1000),
          occurredAtSource: "provider",
          providerMessageSid: `SM${crypto.randomUUID()}`,
        })
        .returning();
      if (!message) throw new Error("Missing historical SMS");
      await database.db.insert(textInboundClaims).values({
        userId,
        connectionId,
        consentEpoch: 1,
        messageId: message.id,
        createdAt: message.occurredAt,
      });
    }
    const completions = () =>
      database.db
        .select()
        .from(financeSmsCompletions)
        .where(eq(financeSmsCompletions.userId, userId));
    const bindings = () =>
      database.db.select().from(textReplyBindings).where(eq(textReplyBindings.userId, userId));
    const finance = { inspectSmsReceipt: vi.fn(), executeAnswer: vi.fn() };
    const recovery = createTextingRecoveryService({
      db: database.db,
      enabled: () => true,
      finance,
      now,
    });
    // 1 am local time. This is a reply to a direct message.
    const acknowledge = (at = new Date("2026-11-05T06:00:00Z")) =>
      createFinanceSmsAcknowledgementDispatcher({
        db: database.db,
        enabled: () => true,
        now: () => at,
        recovery,
        texting: service,
      })();
    return {
      service,
      inbound,
      questions,
      queue,
      legacyReply,
      userId,
      phone,
      completions,
      bindings,
      finance,
      recovery,
      acknowledge,
      twilio,
      historical,
      now,
      advance: (milliseconds: number) => {
        current = new Date(current.getTime() + milliseconds);
      },
    };
  }

  it.each([true, false])(
    "keeps new requests out of free-text Finance answers (enrolled %s)",
    async (enabled) => {
      const f = await fixture(enabled);
      await f.questions(["free_text"]);
      const sid = `SM${crypto.randomUUID()}`;
      await f.inbound("Schedule lunch tomorrow", sid);
      await f.inbound("Schedule lunch tomorrow", sid);
      expect(await f.queue()).toMatchObject([{ cancelledAt: enabled ? null : expect.any(Date) }]);
      expect(await f.legacyReply()).toMatchObject({ state: "unavailable" });
      expect(await f.bindings()).toMatchObject([{ state: "open", inboundClaimId: null }]);
    },
  );
  it("preserves exact bounded choice answers and explicitly numbered free-text answers", async () => {
    const choice = await fixture();
    await choice.questions(["choices"]);
    await choice.inbound("yes");
    expect(await choice.queue()).toHaveLength(0);
    const tagged = await database.db
      .select()
      .from(textMessages)
      .where(eq(textMessages.userId, choice.userId));
    expect(tagged.find((message) => message.direction === "inbound")).toMatchObject({
      workspaces: ["finances"],
      senderKind: "human",
      classifiedAt: expect.any(Date),
      replyToMessageIds: [expect.any(String)],
    });
    expect(await choice.bindings()).toMatchObject([
      { state: "pending", canonicalAnswer: "yes", inboundClaimId: expect.any(String) },
    ]);
    expect(await choice.legacyReply()).toMatchObject({ state: "pending" });
    const text = await fixture();
    await text.questions(["free_text"]);
    await text.inbound("1: Yes, with Sam");
    expect(await text.queue()).toHaveLength(0);
    expect(await text.legacyReply()).toMatchObject({ state: "pending" });
  });
  it.each([true, false])(
    "clarifies once during quiet hours even if a sibling expires before recovery (enrolled %s)",
    async (enabled) => {
      const f = await fixture(enabled);
      await f.questions(["choices", "choices"], true, [3000]);
      const sid = `SM${crypto.randomUUID()}`;
      await Promise.all([f.inbound("yes", sid), f.inbound("yes", sid)]);
      expect(await f.queue()).toHaveLength(0);
      expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
      f.advance(2000);
      expect((await f.bindings()).filter((row) => row.expiresAt > f.now())).toHaveLength(1);
      await f.recovery.runPage(f.userId, { limit: 10 });
      expect(f.finance.executeAnswer).not.toHaveBeenCalled();
      expect((await f.bindings()).every((row) => !row.inboundClaimId)).toBe(true);
      await f.acknowledge();
      await f.acknowledge();
      expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
      expect(await f.completions()).toMatchObject([
        { acknowledgementMessageId: expect.any(String) },
      ]);
    },
  );

  it("holds a late clarification until quiet hours end", async () => {
    const f = await fixture();
    await f.questions(["choices", "choices"]);
    await f.inbound("yes");
    // The text was sent an hour ago but only just arrived, and it is 1 am where the person is.
    const now = new Date();
    const offset = ((1 - now.getUTCHours() + 36) % 24) - 12;
    await database.db
      .update(users)
      .set({ planningTimezone: `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}` })
      .where(eq(users.id, f.userId));
    await f.acknowledge(now);
    expect(f.twilio.sendMessage).not.toHaveBeenCalled();
    await database.db.insert(notificationPreferences).values({
      userId: f.userId,
      scope: "global",
      revision: 1,
      preferences: { ...defaultNotificationPreferences, quietMode: "any_time" },
    });
    await f.acknowledge(now);
    expect(f.twilio.sendMessage).toHaveBeenCalledTimes(1);
  });

  it.each(["global", "finances", "revoked"] as const)(
    "keeps direct clarification suppressed when %s is disabled",
    async (scope) => {
      const f = await fixture();
      await f.questions(["choices", "choices"]);
      await f.inbound("yes");
      if (scope === "revoked") await f.inbound("STOP");
      else
        await database.db.insert(notificationPreferences).values({
          userId: f.userId,
          scope,
          revision: 1,
          preferences: { ...defaultNotificationPreferences, enabled: false },
        });
      await f.acknowledge();
      expect(f.twilio.sendMessage).not.toHaveBeenCalled();
      expect(await f.completions()).toMatchObject([
        { disposition: "clarification_required", acknowledgementMessageId: null },
      ]);
    },
  );
  it("preserves a literal selector-looking choice from a fresh, single-item prompt", async () => {
    const f = await fixture();
    await f.questions(["choices"], true, [], ["1:1"]);
    await f.inbound("1:1");
    expect(await f.bindings()).toMatchObject([
      { state: "pending", canonicalAnswer: "1:1", inboundClaimId: expect.any(String) },
    ]);
    expect(await f.queue()).toHaveLength(0);
  });
  it.each(["1. approve", "1) yes", "1, 2"])(
    "clarifies a malformed selector %s without enqueuing work",
    async (body) => {
      const f = await fixture();
      await f.questions(["choices", "choices"]);
      await f.inbound(body);
      expect(await f.queue()).toHaveLength(0);
      expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
      expect((await f.bindings()).every((row) => row.state === "open")).toBe(true);
    },
  );
  it.each([1, 2])(
    "requires the surviving item's number when item %i expires before receipt",
    async (expired) => {
      const f = await fixture();
      await f.questions(["choices", "choices"], true, expired === 1 ? [500] : [7_200_000, 500]);
      await f.inbound("yes");
      expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
      expect((await f.bindings()).every((row) => !row.inboundClaimId)).toBe(true);
      await f.inbound(`${3 - expired}: yes`);
      expect((await f.bindings()).find((row) => row.itemNumber !== expired)).toMatchObject({
        state: "pending",
        canonicalAnswer: "yes",
      });
    },
  );
  it("blocks a historical numbered answer with a different saved outbound reference", async () => {
    const f = await fixture(false);
    await f.questions(["choices"]);
    await f.historical("1: yes", [crypto.randomUUID()]);
    expect(await f.legacyReply()).toMatchObject({ state: "unavailable", reason: "ambiguous" });
    expect(await f.bindings()).toMatchObject([{ state: "open", inboundClaimId: null }]);
  });
  it("does not reassign the same selector after an overlapping batch expires", async () => {
    const f = await fixture(false);
    await f.questions(["choices"], true, [500]);
    await f.questions(["choices"]);
    await f.inbound("1: yes");
    expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
    expect((await f.bindings()).every((row) => !row.inboundClaimId)).toBe(true);
  });
  it("allows explicitly numbered answers in a later disjoint batch", async () => {
    const f = await fixture();
    await f.questions(["choices"], true, [500]);
    f.advance(2000);
    await f.questions(["choices"]);
    await f.inbound("1: yes");
    expect(await f.completions()).toHaveLength(0);
    expect((await f.bindings()).filter((row) => row.inboundClaimId)).toMatchObject([
      { canonicalAnswer: "yes", state: "pending" },
    ]);
  });
  it("does not route an answer to an unconfirmed outbound to a general agent", async () => {
    const f = await fixture();
    await f.questions(["choices"], false);
    await f.inbound("yes");
    expect(await f.queue()).toHaveLength(0);
    expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
  });
  it.each([true, false])(
    "clarifies unnumbered free text even when it starts with yes (enrolled %s)",
    async (enabled) => {
      const f = await fixture(enabled);
      await f.questions(["free_text"]);
      await f.inbound("Yes, with Sam");
      expect(await f.queue()).toHaveLength(0);
      expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
      expect(await f.legacyReply()).toMatchObject({ state: "unavailable" });
    },
  );
  it.each(["Schedule lunch tomorrow", "Dinner with Sam"])(
    "never infers a Finance answer from historical raw text %s",
    async (body) => {
      const f = await fixture(false);
      await f.questions(["free_text"]);
      await f.historical(body);
      await createFinanceSmsContextDispatcher({
        db: database.db,
        enabled: () => true,
        now: f.now,
      })();
      await f.recovery.runPage(f.userId, { limit: 10 });
      expect(await f.queue()).toMatchObject([{ cancelledAt: expect.any(Date) }]);
      expect(await f.completions()).toHaveLength(0);
      expect(await f.bindings()).toMatchObject([{ state: "open", inboundClaimId: null }]);
      expect(f.finance.executeAnswer).not.toHaveBeenCalled();
    },
  );
  it("cannot infer an unnumbered historical target from a surviving choice", async () => {
    const f = await fixture(false);
    await f.questions(["choices"]);
    await f.historical("yes");
    await f.recovery.runPage(f.userId, { limit: 10 });
    await f.recovery.runPage(f.userId, { limit: 10 });
    expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
    expect(await f.bindings()).toMatchObject([{ state: "open", inboundClaimId: null }]);
    expect(f.finance.executeAnswer).not.toHaveBeenCalled();
  });
  it("keeps a stale numbered answer out of the general queue", async () => {
    const f = await fixture();
    await f.inbound("1: yes");
    expect(await f.completions()).toMatchObject([{ disposition: "clarification_required" }]);
    expect(await f.queue()).toHaveLength(0);
  });
  it.each(["reverify", "restart", "reassign"])(
    "rejects ordinary SMS when the number changes during provider lookup (%s)",
    async (action) => {
      const f = await fixture();
      let owner = f.userId;
      const sid = `SM${crypto.randomUUID()}`;
      vi.mocked(f.twilio.getMessageOccurredAt).mockImplementationOnce(async () => {
        if (action === "restart") {
          await f.inbound("STOP");
          await f.inbound("START");
        } else {
          if (action === "reassign") {
            owner = crypto.randomUUID();
            await f.service.disconnect(f.userId);
            await database.db.insert(users).values({
              id: owner,
              email: `${owner}@example.test`,
              displayName: "New owner",
              passwordHash: "unused",
            });
          }
          const challenge = await f.service.startVerification(owner, {
            country: "US",
            phoneNumber: f.phone,
            consentAccepted: true,
            consentVersion: textingConsentVersion,
          });
          await f.service.checkVerification(owner, challenge.id, "123456");
        }
        // Independently prove that an epoch change wins even if provider time is ahead.
        return new Date(f.now().getTime() + 1000);
      });
      await f.inbound("Prior owner private request", sid);
      expect(
        await database.db.query.textMessages.findFirst({
          where: eq(textMessages.providerMessageSid, sid),
        }),
      ).toBeUndefined();
      const boundary = f.now();
      for (const offset of [-1000, 0]) {
        vi.mocked(f.twilio.getMessageOccurredAt).mockResolvedValueOnce(
          new Date(boundary.getTime() + offset),
        );
        await f.inbound("Late private request", sid);
        expect(
          await database.db.query.textMessages.findFirst({
            where: eq(textMessages.providerMessageSid, sid),
          }),
        ).toBeUndefined();
      }
      const fresh = `SM${crypto.randomUUID()}`;
      await f.inbound("New request", fresh);
      expect(
        await database.db.query.textMessages.findFirst({
          where: eq(textMessages.providerMessageSid, fresh),
        }),
      ).toMatchObject({ userId: owner });
    },
  );
  it("records HELP without creating executable reply work", async () => {
    const f = await fixture();
    await f.questions(["free_text"]);
    await f.inbound("HELP");
    expect(await f.queue()).toHaveLength(0);
    expect(
      await database.db
        .select()
        .from(textInboundClaims)
        .where(eq(textInboundClaims.userId, f.userId)),
    ).toHaveLength(0);
    expect(
      (await database.db.select().from(textMessages).where(eq(textMessages.userId, f.userId))).some(
        (message) => message.body === "HELP",
      ),
    ).toBe(true);
  });
  it.each(["stop", "disconnect", "reverify"])(
    "cancels queued work after %s without releasing its routing ownership",
    async (action) => {
      const f = await fixture();
      await f.inbound("Create a task for tomorrow");
      if (action === "stop") await f.inbound("STOP");
      else if (action === "disconnect") await f.service.disconnect(f.userId);
      else {
        const challenge = await f.service.startVerification(f.userId, {
          country: "US",
          phoneNumber: f.phone,
          consentAccepted: true,
          consentVersion: textingConsentVersion,
        });
        await f.service.checkVerification(f.userId, challenge.id, "123456");
      }
      const queued = await f.queue();
      expect(queued).toHaveLength(1);
      expect(queued[0]?.cancelledAt).toBeInstanceOf(Date);
      expect(await f.legacyReply()).toMatchObject({ state: "unavailable" });
    },
  );
});
