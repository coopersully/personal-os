import { resolve } from "node:path";
import type { TwilioConnector } from "@personal-os/connectors";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  textInboundClaims,
  textingConnections,
  textingConsentEvents,
  textingVerificationChallenges,
  textMessages,
  users,
} from "@personal-os/database";
import { type StartTextingVerificationInput, textingConsentVersion } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { AppError } from "./errors.js";
import { createTextingService } from "./texting-service.js";
import type { Principal } from "./types.js";

describe.sequential("texting service", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let current = new Date("2026-08-28T16:30:00.000Z");
  const encryptionKey = Buffer.alloc(32, 7).toString("base64");
  const userId = "11111111-1111-4111-8111-111111111111";
  const principal: Principal = {
    actorId: "agent-token",
    actorType: "agent",
    scopes: new Set(["texting:read", "texting:write"]),
    userId,
  };
  const twilio: TwilioConnector = {
    checkVerification: vi.fn(async (_sid, code) =>
      code === "123456" ? "approved" : code === "000000" ? "failed" : "pending",
    ),
    getMessageOccurredAt: vi.fn(async () => current),
    sendMessage: vi.fn(async () => ({
      sid: `SM${crypto.randomUUID()}`,
      status: "queued",
      dateCreated: current,
    })),
    startVerification: vi.fn(async () => ({ sid: `VE${crypto.randomUUID()}`, status: "pending" })),
    validateWebhook: vi.fn(() => true),
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    await database.db.insert(users).values({
      displayName: "Text User",
      email: "text@example.com",
      id: userId,
      passwordHash: "unused",
    });
    await database.db.insert(users).values({
      displayName: "Second Text User",
      email: "text2@example.com",
      id: "22222222-2222-4222-8222-222222222222",
      passwordHash: "unused",
    });
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("fences missing ownership, duplicate replies, and webhook races before side effects", async () => {
    const ownerId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      displayName: "Boundary fixture",
      email: `${ownerId}@example.com`,
      passwordHash: "unused",
    });
    const provider: TwilioConnector = {
      ...twilio,
      startVerification: async () => ({ sid: "VEboundary", status: "pending" }),
      checkVerification: async () => "approved",
      getMessageOccurredAt: vi.fn(async () => current),
      sendMessage: vi.fn(),
    };
    const options = {
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey,
      senderPhoneNumber: "+18885550100",
      twilio: provider,
      now: () => current,
    };
    const service = createTextingService(options);
    const owner = { ...principal, userId: ownerId };
    for (const cursor of ["aroundCursor", "beforeCursor", "afterCursor"] as const)
      await expect(
        service.conversation(owner, "UTC", { limit: 50, [cursor]: crypto.randomUUID() }),
      ).rejects.toMatchObject({ code: "invalid_request" });
    const prepare = vi.fn();
    await expect(service.sendNotification(crypto.randomUUID(), prepare)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(prepare).not.toHaveBeenCalled();
    const challenge = await service.startVerification(ownerId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550777",
    });
    await service.checkVerification(ownerId, challenge.id, "123456");
    await expect(service.disconnect(ownerId, principal)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect((await service.getConnection(ownerId)).state).toBe("active");
    await service.inbound({
      From: "+12125550777",
      To: "+18885550199",
      MessageSid: "SMwrong-destination",
      Body: "Do not route",
    });
    expect((await service.conversation(owner, "UTC", { limit: 50 })).messages).toEqual([]);
    vi.mocked(provider.getMessageOccurredAt).mockResolvedValueOnce(
      new Date(current.getTime() + 1000),
    );
    await service.inbound({
      From: "+12125550777",
      MessageSid: "SMboundary-message",
      Body: "Hello",
    });
    const before = await service.conversation(owner, "UTC", { limit: 50 });
    const target = before.messages[0];
    if (!target || !before.conversationReceipt) throw new Error("Expected inbound evidence");
    await expect(
      service.send(owner, "UTC", {
        body: "Duplicate reference",
        contentKind: "concise",
        conversationReceipt: before.conversationReceipt,
        replyToMessageIds: [target.id, target.id],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(provider.sendMessage).not.toHaveBeenCalled();
    await service.updateStatus({
      MessageSid: "SMunknown-delivery",
      MessageStatus: "delivered",
      NumSegments: "1",
    });
    expect((await service.conversation(owner, "UTC", { limit: 50 })).messages).toEqual(
      before.messages,
    );
    const disabled = createTextingService({
      db: database.db,
      enabled: true,
      apiBaseUrl: "https://api.example.com",
      encryptionKey,
      senderPhoneNumber: "+18885550100",
    });
    await expect(
      disabled.inbound({ From: "+12125550777", MessageSid: "SMno-provider" }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    vi.mocked(provider.getMessageOccurredAt).mockImplementationOnce(async () => {
      await service.disconnect(ownerId);
      return current;
    });
    await service.inbound({
      From: "+12125550777",
      MessageSid: "SMdisconnect-race",
      Body: "Arrives during disconnect",
    });
    const after = await service.conversation(owner, "UTC", { limit: 50 });
    expect(after.connection.state).toBe("disconnected");
    expect(after.messages).toEqual(before.messages);
  });

  it("loads an old anchor with bounded neighbors and rejects foreign or missing anchors", async () => {
    const ownerId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      displayName: "Anchor owner",
      email: `${ownerId}@example.com`,
      passwordHash: "unused",
    });
    const service = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey,
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    const challenge = await service.startVerification(ownerId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550999",
    });
    await service.checkVerification(ownerId, challenge.id, "123456");
    const connection = await database.db.query.textingConnections.findFirst({
      where: eq(textingConnections.userId, ownerId),
    });
    if (!connection) throw new Error("Expected verified connection");
    const ids = Array.from({ length: 120 }, () => crypto.randomUUID());
    await database.db.insert(textMessages).values(
      ids.map((id, index) => ({
        id,
        body: `Anchor fixture ${index}`,
        connectionId: connection.id,
        direction: "inbound" as const,
        occurredAt: new Date(current.getTime() + index * 1000),
        occurredAtSource: "nohmi" as const,
        status: "unknown" as const,
        userId: ownerId,
        workspaces: ["tasks" as const],
      })),
    );
    const owner = { ...principal, userId: ownerId };
    const latest = await service.conversation(owner, "UTC", { limit: 50 });
    expect(latest.messages.some((message) => message.id === ids[30])).toBe(false);
    const around = await service.conversation(owner, "UTC", { limit: 50, aroundCursor: ids[30] });
    expect(around.messages.map((message) => message.id)).toEqual(ids.slice(6, 56));
    expect(around).toMatchObject({
      conversationReceipt: null,
      hasEarlierMessages: true,
      earlierCursor: ids[6],
      newerCursor: ids[55],
    });
    const newest = await service.conversation(owner, "UTC", { limit: 50, aroundCursor: ids[119] });
    expect(newest.messages.at(-1)?.id).toBe(ids[119]);
    expect(newest.newerCursor).toBeNull();
    const single = await service.conversation(owner, "UTC", { limit: 1, aroundCursor: ids[30] });
    expect(single.messages.map((message) => message.id)).toEqual([ids[30]]);
    await expect(
      service.conversation(owner, "UTC", { limit: 50, aroundCursor: ids[30], workspace: "mail" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.conversation(owner, "UTC", { limit: 50, aroundCursor: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    // A second verified owner cannot retrieve the first owner's anchor.
    const otherId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: otherId,
      displayName: "Other anchor owner",
      email: `${otherId}@example.com`,
      passwordHash: "unused",
    });
    const otherChallenge = await service.startVerification(otherId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550888",
    });
    await service.checkVerification(otherId, otherChallenge.id, "123456");
    await expect(
      service.conversation({ ...principal, userId: otherId }, "UTC", {
        limit: 50,
        aroundCursor: ids[30],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it.each([undefined, "2026-09-12"])(
    "rejects stale consent %s before persistence or provider handoff",
    async (consentVersion) => {
      const service = createTextingService({
        apiBaseUrl: "https://api.example.com",
        db: database.db,
        enabled: true,
        encryptionKey,
        senderPhoneNumber: "+18885550100",
        twilio,
      });
      const before = await database.db.select().from(textingVerificationChallenges);
      const providerCalls = vi.mocked(twilio.startVerification).mock.calls.length;
      await expect(
        service.startVerification(userId, {
          consentAccepted: true,
          consentVersion,
          country: "US",
          phoneNumber: "+12125550123",
        } as unknown as StartTextingVerificationInput),
      ).rejects.toMatchObject({ code: "invalid_request" });
      expect(vi.mocked(twilio.startVerification).mock.calls.length).toBe(providerCalls);
      expect(await database.db.select().from(textingVerificationChallenges)).toEqual(before);
    },
  );

  it.each([false, true])(
    "does not activate a superseded challenge with existing connection %s",
    async (hasConnection) => {
      const person = crypto.randomUUID();
      await database.db.insert(users).values({
        id: person,
        displayName: "Race fixture",
        email: `${person}@example.com`,
        passwordHash: "unused",
      });
      const service = createTextingService({
        apiBaseUrl: "https://api.example.com",
        db: database.db,
        enabled: true,
        encryptionKey,
        now: () => current,
        senderPhoneNumber: "+18885550100",
        twilio,
      });
      const enroll = (lastDigit: number) =>
        service.startVerification(person, {
          consentAccepted: true,
          consentVersion: textingConsentVersion,
          country: "US",
          phoneNumber: `+1202555${hasConnection ? "88" : "87"}0${lastDigit}`,
        });
      if (hasConnection) {
        const initial = await enroll(1);
        await service.checkVerification(person, initial.id, "123456");
      }
      const before = await database.db.query.textingConnections.findFirst({
        where: eq(textingConnections.userId, person),
      });
      const eventsBefore = await database.db
        .select()
        .from(textingConsentEvents)
        .where(eq(textingConsentEvents.userId, person));
      const challenge = await enroll(2);
      let release: (status: "approved") => void = () => {};
      let started: () => void = () => {};
      const checking = new Promise<void>((resolve) => {
        started = resolve;
      });
      vi.mocked(twilio.checkVerification).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
            started();
          }),
      );
      const request = service.checkVerification(person, challenge.id, "123456");
      const rejected = expect(request).rejects.toMatchObject({ code: "invalid_request" });
      await checking;
      await enroll(3);
      release("approved");
      await rejected;
      expect(
        await database.db.query.textingConnections.findFirst({
          where: eq(textingConnections.userId, person),
        }),
      ).toEqual(before);
      expect(
        await database.db
          .select()
          .from(textingConsentEvents)
          .where(eq(textingConsentEvents.userId, person)),
      ).toEqual(eventsBefore);
      expect(
        await database.db.query.textingVerificationChallenges.findFirst({
          where: eq(textingVerificationChallenges.id, challenge.id),
        }),
      ).toMatchObject({ status: "cancelled" });
    },
  );

  it("persists verification before and after the provider handoff", async () => {
    const service = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey,
      now: () => current,
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    let releaseProvider: ((value: { sid: string; status: string }) => void) | undefined;
    let providerStarted: (() => void) | undefined;
    const started = new Promise<void>((resolveStarted) => {
      providerStarted = resolveStarted;
    });
    vi.mocked(twilio.startVerification).mockImplementationOnce(
      () =>
        new Promise((resolveProvider) => {
          releaseProvider = resolveProvider;
          providerStarted?.();
        }),
    );
    const request = service.startVerification("22222222-2222-4222-8222-222222222222", {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12025550124",
    });
    await started;
    const startingChallenge = await database.db.query.textingVerificationChallenges.findFirst({
      orderBy: (challenge, { desc }) => [desc(challenge.createdAt), desc(challenge.id)],
      where: eq(textingVerificationChallenges.userId, "22222222-2222-4222-8222-222222222222"),
    });
    expect(startingChallenge).toMatchObject({ providerVerificationSid: null, status: "starting" });
    await expect(
      service.startVerification("22222222-2222-4222-8222-222222222222", {
        consentAccepted: true,
        consentVersion: textingConsentVersion,
        country: "US",
        phoneNumber: "+12025550124",
      }),
    ).resolves.toMatchObject({ status: "pending" });
    releaseProvider?.({ sid: "VEdurable", status: "pending" });
    await expect(request).rejects.toBeInstanceOf(AppError);
    expect(
      await database.db.query.textingVerificationChallenges.findFirst({
        where: eq(textingVerificationChallenges.id, startingChallenge?.id ?? crypto.randomUUID()),
      }),
    ).toMatchObject({ status: "cancelled" });

    vi.mocked(twilio.startVerification).mockRejectedValueOnce(new Error("verify unavailable"));
    await expect(
      service.startVerification("22222222-2222-4222-8222-222222222222", {
        consentAccepted: true,
        consentVersion: textingConsentVersion,
        country: "US",
        phoneNumber: "+12025550124",
      }),
    ).rejects.toThrow("verify unavailable");
    expect(
      await database.db.query.textingVerificationChallenges.findFirst({
        orderBy: (challenge, { desc }) => [desc(challenge.createdAt), desc(challenge.id)],
        where: eq(textingVerificationChallenges.userId, "22222222-2222-4222-8222-222222222222"),
      }),
    ).toMatchObject({ status: "uncertain" });
  }, 15_000);

  it("runs verification, conversation safety, sending, consent synchronization, and disconnect", async () => {
    const service = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey,
      now: () => current,
      senderPhoneNumber: "+18885550100",
      twilio,
    });

    expect(await service.getConnection(userId)).toMatchObject({ id: null, providerReady: true });
    current = new Date(current.getTime() - 1000);
    const challenge = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+1 212 555 0123",
    });
    expect(challenge).toMatchObject({ maskedPhoneNumber: "••• ••• 0123", status: "pending" });
    await expect(
      service.checkVerification(userId, crypto.randomUUID(), "123456"),
    ).rejects.toMatchObject({ code: "not_found" });
    const failedChallenge = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    await expect(
      service.checkVerification(userId, failedChallenge.id, "000000"),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(service.checkVerification(userId, challenge.id, "123456")).rejects.toMatchObject({
      code: "not_found",
    });
    const approvedChallenge = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    // A deployment between requesting and checking the code must not rewrite consent.
    await database.db
      .update(textingVerificationChallenges)
      .set({ consentVersion: "2026-08-28-v1" })
      .where(eq(textingVerificationChallenges.id, approvedChallenge.id));
    const connection = await service.checkVerification(userId, approvedChallenge.id, "123456");
    current = new Date(current.getTime() + 1000);
    expect(
      await database.db.query.textingConnections.findFirst({
        where: eq(textingConnections.userId, userId),
      }),
    ).toMatchObject({ consentVersion: "2026-08-28-v1" });
    expect(connection).toMatchObject({ state: "active", senderPhoneNumber: "+18885550100" });

    const empty = await service.conversation(principal, "America/New_York", { limit: 100 });
    expect(empty.currentLocalDateTime).toContain("12:30:00 PM");
    expect(empty.conversationReceipt).toBeTruthy();
    await expect(
      service.send(principal, "America/New_York", {
        body: "Unrelated reference",
        contentKind: "concise",
        conversationReceipt: empty.conversationReceipt ?? "",
        workspaces: ["calendar"],
        replyToMessageIds: [crypto.randomUUID()],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const sent = await service.send(principal, "America/New_York", {
      workspaces: ["calendar"],
      body: "The appointment is at 3 PM.",
      contentKind: "concise",
      conversationReceipt: empty.conversationReceipt ?? "",
    });
    expect(sent).toMatchObject({
      workspaces: ["calendar"],
      senderKind: principal.actorType === "agent" ? "agent" : "human",
      classifiedAt: current,
    });
    expect(sent.body).toBe("nohmi: The appointment is at 3 PM.\nReply STOP to unsubscribe.");
    expect(
      (await database.db.select().from(textMessages).where(eq(textMessages.id, sent.id)))[0]
        ?.providerSubmittedAt,
    ).toEqual(current);
    expect(twilio.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ to: "+12125550123" }),
    );
    await expect(
      service.send(principal, "America/New_York", {
        body: "Stale retry",
        contentKind: "concise",
        conversationReceipt: empty.conversationReceipt ?? "",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    await service.inbound({ Body: "Got it", From: "+12125550123", MessageSid: "SMinbound1" });
    const signedClaims = await database.db
      .select()
      .from(textInboundClaims)
      .where(eq(textInboundClaims.userId, userId));
    expect(signedClaims).toHaveLength(1);
    expect(signedClaims[0]).toMatchObject({
      connectionId: connection.id,
      consentEpoch: connection.consentEpoch,
    });
    await service.inbound({ Body: "Got it", From: "+12125550123", MessageSid: "SMinbound1" });
    expect(
      await database.db
        .select()
        .from(textInboundClaims)
        .where(eq(textInboundClaims.userId, userId)),
    ).toHaveLength(1);
    const read = await service.conversation(principal, "America/New_York", { limit: 100 });
    expect(read.messages).toHaveLength(2);
    expect(read.messages.every((message) => message.localDateTime.includes("12:30:00 PM"))).toBe(
      true,
    );
    expect(read.messages.every((message) => message.localDateTime.includes("GMT-04:00"))).toBe(
      true,
    );
    const latestPage = await service.conversation(principal, "UTC", { limit: 1 });
    expect(latestPage.hasEarlierMessages).toBe(true);
    expect(latestPage.conversationReceipt).toBeTruthy();
    const earlierPage = await service.conversation(principal, "UTC", {
      beforeCursor: latestPage.earlierCursor ?? undefined,
      limit: 1,
    });
    expect(earlierPage.conversationReceipt).toBeNull();
    expect(earlierPage.messages).toHaveLength(1);
    const newerPage = await service.conversation(principal, "UTC", {
      afterCursor: earlierPage.newerCursor ?? earlierPage.messages[0]?.id,
      limit: 1,
    });
    expect(newerPage.conversationReceipt).toBeNull();
    expect(newerPage.messages).toHaveLength(1);
    await expect(
      service.send(principal, "America/New_York", {
        body: "series",
        contentKind: "concise",
        conversationReceipt: read.conversationReceipt ?? "",
        seriesId: crypto.randomUUID(),
        seriesPart: 1,
        seriesTotal: 2,
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.send(principal, "America/New_York", {
        body: "a".repeat(400),
        contentKind: "essential_context",
        conversationReceipt: read.conversationReceipt ?? "",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    const longRead = await service.conversation(principal, "America/New_York", { limit: 100 });
    await expect(
      service.send(principal, "America/New_York", {
        body: "a".repeat(700),
        contentKind: "essential_context",
        conversationReceipt: longRead.conversationReceipt ?? "",
        necessity: "The requested details cannot be safely shortened.",
      }),
    ).rejects.toMatchObject({ code: "conflict", details: { predictedSegments: 5 } });
    await expect(
      service.send(principal, "America/New_York", {
        body: "a".repeat(1000),
        contentKind: "requested_large_content",
        conversationReceipt: longRead.conversationReceipt ?? "",
        necessity: "The user explicitly requested the complete dataset.",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.send(principal, "America/New_York", {
        body: "a".repeat(1600),
        contentKind: "requested_large_content",
        conversationReceipt: longRead.conversationReceipt ?? "",
        necessity: "The user explicitly requested the complete dataset.",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const messageCountBeforeStop = (await service.conversation(principal, "UTC", { limit: 100 }))
      .messages.length;
    const stopOccurredAt = new Date(current.getTime() + 2_000);
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(stopOccurredAt);
    await service.inbound({
      Body: "UNSUBSCRIBE",
      From: "+12125550123",
      MessageSid: "SMstop",
      OptOutType: "STOP",
    });
    expect((await service.getConnection(userId)).state).toBe("opted_out");
    expect(
      await database.db
        .select()
        .from(textInboundClaims)
        .where(eq(textInboundClaims.userId, userId)),
    ).toHaveLength(1);
    const stoppedConversation = await service.conversation(principal, "UTC", { limit: 100 });
    expect(stoppedConversation.messages).toHaveLength(messageCountBeforeStop + 1);
    expect(stoppedConversation.messages.some((message) => message.text === "UNSUBSCRIBE")).toBe(
      true,
    );
    await service.inbound({
      Body: "UNSUBSCRIBE",
      From: "+12125550123",
      MessageSid: "SMstop",
      OptOutType: "STOP",
    });
    expect((await service.conversation(principal, "UTC", { limit: 100 })).messages).toHaveLength(
      stoppedConversation.messages.length,
    );
    await expect(
      service.send(principal, "America/New_York", {
        body: "Blocked",
        contentKind: "concise",
        conversationReceipt: read.conversationReceipt ?? "",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(
      new Date(stopOccurredAt.getTime() - 1_000),
    );
    await service.inbound({ Body: "START", From: "+12125550123", MessageSid: "SMstart-delayed" });
    expect((await service.getConnection(userId)).state).toBe("opted_out");
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(
      new Date(stopOccurredAt.getTime() + 1_000),
    );
    await service.inbound({ Body: "START", From: "+12125550123", MessageSid: "SMstart" });
    expect((await service.getConnection(userId)).state).toBe("active");
    const tiedConsentTime = new Date(stopOccurredAt.getTime() + 1_000);
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(tiedConsentTime);
    await service.inbound({ Body: "STOP", From: "+12125550123", MessageSid: "SMstop-tied" });
    expect((await service.getConnection(userId)).state).toBe("opted_out");
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(
      new Date(tiedConsentTime.getTime() + 1_000),
    );
    await service.inbound({ Body: "START", From: "+12125550123", MessageSid: "SMrestart" });
    expect((await service.getConnection(userId)).state).toBe("active");

    await service.updateStatus({
      MessageSid: sent.providerMessageSid ?? "",
      MessageStatus: "delivered",
      NumSegments: "2",
    });
    await service.updateStatus({
      MessageSid: sent.providerMessageSid ?? "",
      MessageStatus: "failed",
    });
    const stored = await database.db.query.textMessages.findFirst({
      where: eq(textMessages.id, sent.id),
    });
    expect(stored).toMatchObject({ actualSegments: 2, status: "delivered" });
    await service.updateStatus({});
    await service.inbound({ Body: "Unknown", From: "+14165550123", MessageSid: "SMunknown" });

    await service.disconnect(userId);
    expect((await service.getConnection(userId)).state).toBe("disconnected");
    const reconnect = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    await database.db
      .update(textingVerificationChallenges)
      .set({ consentVersion: "2026-08-28-v1" })
      .where(eq(textingVerificationChallenges.id, reconnect.id));
    expect((await service.checkVerification(userId, reconnect.id, "123456")).state).toBe("active");
    expect(
      await database.db.query.textingConnections.findFirst({
        where: eq(textingConnections.userId, userId),
      }),
    ).toMatchObject({ consentVersion: "2026-08-28-v1" });
    await service.disconnect("22222222-2222-4222-8222-222222222222");
  }, 15_000);

  it("fails closed when the provider is disabled and validates message stops", async () => {
    const disabled = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: false,
      encryptionKey,
      senderPhoneNumber: "",
    });
    expect(await disabled.getConnection("22222222-2222-4222-8222-222222222222")).toMatchObject({
      providerReady: false,
    });
    await expect(
      disabled.conversation(
        { ...principal, userId: "22222222-2222-4222-8222-222222222222" },
        "UTC",
        { limit: 10 },
      ),
    ).resolves.toMatchObject({ conversationReceipt: null, messages: [] });
    await expect(
      disabled.startVerification(userId, {
        consentAccepted: true,
        consentVersion: textingConsentVersion,
        country: "US",
        phoneNumber: "+12125550123",
      }),
    ).rejects.toBeInstanceOf(AppError);
    const disabledWebhooks = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: false,
      encryptionKey,
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    const before = (
      await database.db.select().from(textInboundClaims).where(eq(textInboundClaims.userId, userId))
    ).length;
    await disabledWebhooks.inbound({
      Body: "Ignored while disabled",
      From: "+12125550123",
      MessageSid: "SMdisabled-ordinary",
    });
    expect(
      await database.db
        .select()
        .from(textInboundClaims)
        .where(eq(textInboundClaims.userId, userId)),
    ).toHaveLength(before);
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(
      new Date(current.getTime() + 100_000),
    );
    await disabledWebhooks.inbound({
      Body: "STOP",
      From: "+12125550123",
      MessageSid: "SMdisabled-stop",
    });
    expect((await disabledWebhooks.getConnection(userId)).state).toBe("opted_out");
    vi.mocked(twilio.getMessageOccurredAt).mockResolvedValueOnce(
      new Date(current.getTime() + 101_000),
    );
    await disabledWebhooks.inbound({
      Body: "START",
      From: "+12125550123",
      MessageSid: "SMdisabled-start",
    });
    expect((await disabledWebhooks.getConnection(userId)).state).toBe("active");
  }, 15_000);

  it("enforces graduated length reviews, series rules, quotas, and provider blocks", async () => {
    const service = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey,
      now: () => current,
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    await service.inbound({ Body: "START", From: "+12125550123", MessageSid: "SMstart2" });
    const sendWithFreshRead = async (input: {
      body: string;
      contentKind: "concise" | "essential_context" | "requested_large_content" | "structured_data";
      exceptionalLengthToken?: string;
      lengthReviewToken?: string;
      necessity?: string;
      seriesId?: string;
      seriesPart?: number;
      seriesTotal?: number;
    }) => {
      const read = await service.conversation(principal, "UTC", { limit: 100 });
      return service.send(principal, "UTC", {
        ...input,
        conversationReceipt: read.conversationReceipt ?? "",
      });
    };
    await sendWithFreshRead({
      body: "a".repeat(400),
      contentKind: "essential_context",
      necessity: "The timing details are all required.",
    });
    await sendWithFreshRead({
      body: "one item",
      contentKind: "structured_data",
      seriesId: crypto.randomUUID(),
      seriesPart: 1,
      seriesTotal: 2,
    });

    const reviewedBody = "a".repeat(700);
    let lengthReviewToken = "";
    try {
      await sendWithFreshRead({
        body: reviewedBody,
        contentKind: "essential_context",
        necessity: "The user needs every instruction.",
      });
    } catch (error) {
      expect(error).toMatchObject({ code: "conflict" });
      lengthReviewToken = (error as AppError).details
        ? ((error as AppError).details as { lengthReviewToken: string }).lengthReviewToken
        : "";
    }
    await sendWithFreshRead({
      body: reviewedBody,
      contentKind: "essential_context",
      lengthReviewToken,
      necessity: "The user needs every instruction.",
    });

    const exceptionalBody = "a".repeat(1000);
    let exceptionalLengthToken = "";
    try {
      await sendWithFreshRead({
        body: exceptionalBody,
        contentKind: "requested_large_content",
        necessity: "The user explicitly requested the complete dataset.",
      });
    } catch (error) {
      exceptionalLengthToken = ((error as AppError).details as { exceptionalLengthToken: string })
        .exceptionalLengthToken;
    }
    await sendWithFreshRead({
      body: exceptionalBody,
      contentKind: "requested_large_content",
      exceptionalLengthToken,
      necessity: "The user explicitly requested the complete dataset.",
    });
    await expect(
      sendWithFreshRead({ body: "rate limited", contentKind: "concise" }),
    ).rejects.toMatchObject({ code: "rate_limited" });

    current = new Date(Date.now() + 2 * 60_000);
    vi.mocked(twilio.sendMessage).mockRejectedValueOnce({ code: 21610 });
    await expect(
      sendWithFreshRead({ body: "provider blocked", contentKind: "concise" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect((await service.getConnection(userId)).state).toBe("opted_out");

    await service.disconnect(userId);
    const blockedReconnect = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    expect((await service.checkVerification(userId, blockedReconnect.id, "123456")).state).toBe(
      "opted_out",
    );
    current = new Date(current.getTime() + 1_000);
    await service.inbound({ Body: "START", From: "+12125550123", MessageSid: "SMstart3" });
    await service.disconnect(userId);
    const activeReconnect = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    expect((await service.checkVerification(userId, activeReconnect.id, "123456")).state).toBe(
      "active",
    );

    // Earlier sends used today's per-person SMS ceiling; a new day reopens it.
    current = new Date(current.getTime() + 25 * 3_600_000);
    vi.mocked(twilio.sendMessage).mockRejectedValueOnce(new Error("provider unavailable"));
    await expect(
      sendWithFreshRead({ body: "temporary failure", contentKind: "concise" }),
    ).rejects.toThrow("provider unavailable");
    const uncertainMessage = await database.db.query.textMessages.findFirst({
      orderBy: (message, { desc }) => [desc(message.createdAt), desc(message.id)],
      where: eq(textMessages.body, "nohmi: temporary failure"),
    });
    expect(uncertainMessage?.status).toBe("unknown");
    vi.mocked(twilio.sendMessage).mockRejectedValueOnce({ status: 400 });
    await expect(
      sendWithFreshRead({ body: "definite rejection", contentKind: "concise" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await database.db.query.textMessages.findFirst({
        where: eq(textMessages.body, "nohmi: definite rejection"),
      }),
    ).toMatchObject({ status: "failed" });
    vi.mocked(twilio.sendMessage).mockResolvedValueOnce({
      sid: "SMinvalidDate",
      status: "queued",
      dateCreated: new Date(Number.NaN),
    });
    await sendWithFreshRead({ body: "invalid provider date", contentKind: "concise" });
    expect(
      await database.db.query.textMessages.findFirst({
        where: eq(textMessages.providerMessageSid, "SMinvalidDate"),
      }),
    ).toMatchObject({ providerSubmittedAt: null });
    vi.mocked(twilio.sendMessage).mockResolvedValueOnce({ sid: "SMaccepted", status: "sent" });
    await sendWithFreshRead({ body: "accepted status", contentKind: "concise" });
    expect(
      await database.db.query.textMessages.findFirst({
        where: eq(textMessages.providerMessageSid, "SMaccepted"),
      }),
    ).toMatchObject({ providerSubmittedAt: null });
    await expect(service.inbound({ MessageSid: "SMmissing" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await service.inbound({ From: "+12125550123", MessageSid: "SMempty" });

    await service.updateStatus({ MessageSid: "missing", MessageStatus: "mystery" });
    await service.updateStatus({ MessageSid: "SMaccepted", MessageStatus: "sent" });
    await service.updateStatus({ MessageSid: "SMaccepted", MessageStatus: "failed" });
    expect(
      await database.db.query.textMessages.findFirst({
        where: eq(textMessages.providerMessageSid, "SMaccepted"),
      }),
    ).toMatchObject({ status: "sent" });
    const expired = await service.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    await database.db
      .update(textingVerificationChallenges)
      .set({ expiresAt: new Date("2020-01-01T00:00:00Z") })
      .where(eq(textingVerificationChallenges.id, expired.id));
    await expect(service.checkVerification(userId, expired.id, "123456")).rejects.toMatchObject({
      code: "invalid_request",
    });
  }, 15_000);

  it("rejects phone reassignment and counts conservative fallback segments", async () => {
    // Start outside the previous test's day so its sends do not count against the SMS ceiling.
    current = new Date(Math.max(current.getTime(), Date.now()) + 50 * 3_600_000);
    const service = createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey,
      now: () => current,
      senderPhoneNumber: "+18885550100",
      twilio,
    });
    const conflict = await service.startVerification("22222222-2222-4222-8222-222222222222", {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    await expect(
      service.checkVerification("22222222-2222-4222-8222-222222222222", conflict.id, "123456"),
    ).rejects.toMatchObject({ code: "conflict" });

    const connection = await database.db.query.textingConnections.findFirst({
      where: eq(textingConnections.userId, userId),
    });
    expect(connection).toBeTruthy();
    if (!connection) return;
    await database.db.insert(textMessages).values({
      body: "legacy outbound",
      connectionId: connection.id,
      direction: "outbound",
      occurredAt: current,
      occurredAtSource: "nohmi",
      status: "sent",
      userId,
    });
    const read = await service.conversation(principal, "UTC", { limit: 100 });
    await expect(
      service.send(principal, "UTC", {
        body: "Fallback quota accounting still sends safely.",
        contentKind: "concise",
        conversationReceipt: read.conversationReceipt ?? "",
      }),
    ).resolves.toMatchObject({ status: "queued" });

    await service.disconnect(userId);
    const reassigned = await service.startVerification("22222222-2222-4222-8222-222222222222", {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550123",
    });
    expect(
      await service.checkVerification(
        "22222222-2222-4222-8222-222222222222",
        reassigned.id,
        "123456",
      ),
    ).toMatchObject({ state: "active" });
    current = new Date(current.getTime() + 1000);
    await service.inbound({ Body: "New owner", From: "+12125550123", MessageSid: "SMreassigned" });
    expect(
      await database.db.query.textMessages.findFirst({
        where: eq(textMessages.providerMessageSid, "SMreassigned"),
      }),
    ).toMatchObject({ userId: "22222222-2222-4222-8222-222222222222" });

    const secondPrincipal = {
      ...principal,
      userId: "22222222-2222-4222-8222-222222222222",
    };
    const secondRead = await service.conversation(secondPrincipal, "UTC", { limit: 100 });
    const concurrent = await Promise.allSettled([
      service.send(secondPrincipal, "UTC", {
        body: "Only once",
        contentKind: "concise",
        conversationReceipt: secondRead.conversationReceipt ?? "",
      }),
      service.send(secondPrincipal, "UTC", {
        body: "Only once",
        contentKind: "concise",
        conversationReceipt: secondRead.conversationReceipt ?? "",
      }),
    ]);
    expect(concurrent.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(concurrent.filter((result) => result.status === "rejected")).toHaveLength(1);
  });
});
