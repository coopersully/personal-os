import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import type { TwilioConnector } from "@personal-os/connectors";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  textingVerificationChallenges,
  users,
} from "@personal-os/database";
import { textingConsentVersion } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createTextingService } from "./texting-service.js";
import type { Principal } from "./types.js";

describe.sequential("texting verification and send guards", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let current = new Date("2026-08-28T16:30:00.000Z");
  const sendMessage = vi.fn();
  const twilio: TwilioConnector = {
    checkVerification: vi.fn(async (_sid: string, code: string) =>
      code === "123456" ? ("approved" as const) : ("pending" as const),
    ),
    getMessageOccurredAt: vi.fn(async () => current),
    sendMessage,
    startVerification: vi.fn(async () => ({ sid: `VE${randomUUID()}`, status: "pending" })),
    validateWebhook: vi.fn(() => true),
  };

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
      displayName: "Text User",
      email: `${userId}@example.com`,
      passwordHash: "unused",
    });
    return userId;
  }

  const service = () =>
    createTextingService({
      apiBaseUrl: "https://api.example.com",
      db: database.db,
      enabled: true,
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
      senderPhoneNumber: "+18885550100",
      twilio,
      now: () => current,
    });

  it("keeps a challenge pending when the provider has not approved the code yet", async () => {
    const userId = await owner();
    const challenge = await service().startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550888",
    });
    await expect(service().checkVerification(userId, challenge.id, "222222")).rejects.toThrow(
      "verification code was not accepted",
    );
    const [stored] = await database.db
      .select()
      .from(textingVerificationChallenges)
      .where(eq(textingVerificationChallenges.id, challenge.id));
    expect(stored?.status).toBe("pending");
    expect((await service().getConnection(userId)).state).not.toBe("active");
  });

  it("refuses to send while texting is not active", async () => {
    const userId = await owner();
    const principal: Principal = {
      actorId: "agent-token",
      actorType: "agent",
      scopes: new Set(["texting:read", "texting:write"]),
      userId,
    };
    await expect(
      service().send(principal, "UTC", {
        body: "Hello",
        contentKind: "concise",
        conversationReceipt: "receipt",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("sends a reply that references an earlier inbound message", async () => {
    const userId = await owner();
    const texting = service();
    const challenge = await texting.startVerification(userId, {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "+12125550999",
    });
    await texting.checkVerification(userId, challenge.id, "123456");

    const principal: Principal = {
      actorId: "agent-token",
      actorType: "agent",
      scopes: new Set(["texting:read", "texting:write"]),
      userId,
    };
    // The provider clock cannot establish consent ordering at the verification boundary.
    await texting.inbound({ From: "+12125550999", MessageSid: `SM${randomUUID()}`, Body: "Tied" });
    expect((await texting.conversation(principal, "UTC", { limit: 50 })).messages).toEqual([]);
    current = new Date(current.getTime() + 1000);
    await texting.inbound({ From: "+12125550999", MessageSid: `SM${randomUUID()}`, Body: "Hi" });
    const before = await texting.conversation(principal, "UTC", { limit: 50 });
    const target = before.messages[0];
    if (!target || !before.conversationReceipt) throw new Error("Expected inbound message");
    sendMessage.mockResolvedValueOnce({ sid: `SM${randomUUID()}`, status: "queued" });
    const sent = await texting.send(principal, "UTC", {
      body: "Hello back",
      contentKind: "concise",
      conversationReceipt: before.conversationReceipt,
      replyToMessageIds: [target.id],
    });
    expect(sent).toMatchObject({ direction: "outbound", replyToMessageIds: [target.id] });
    expect(sent.body).toContain("Hello back");
    expect(sendMessage).toHaveBeenCalledOnce();
  });
});
