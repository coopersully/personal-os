import { createHmac, timingSafeEqual } from "node:crypto";
import { type Database, textingConnections, textMessages, users } from "@personal-os/database";
import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { recordMailDiscussion } from "../mail/chat-context.js";
import { encryptJson } from "../security.js";
import { lockTextingOwner } from "../texting/agent-authority.js";
import { dashboardNoticeBodies } from "../today/dashboard-notices.js";

const owner = "f1000000-0000-4000-8000-000000000001";
const fixtureConnection = "f1000000-0000-4000-8900-000000000001";
const email = "demo+full@nohmi.test";
const binding = "nohmi-local-demo-manager-v1";
const replyKey = "local-demo-manager";
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Local host transport for one seeded fictional account. Its disconnected connection cannot send SMS. */
export function createLocalManagerDemo(db: Database, encryptionKey: string, now: () => Date) {
  async function available(userId: string, store: Database | Transaction = db) {
    if (userId !== owner) return false;
    const user = await store.query.users.findFirst({
      columns: { id: true },
      where: and(eq(users.id, owner), eq(users.email, email)),
    });
    if (!user) return false;
    const connection = await store.query.textingConnections.findFirst({
      columns: { id: true, state: true },
      where: eq(textingConnections.userId, owner),
    });
    return (
      !connection || (connection.id === fixtureConnection && connection.state === "disconnected")
    );
  }
  async function checkFixture(tx: Transaction, userId: string) {
    if (userId !== owner) throw new AppError("forbidden", "Local demo account required.");
    await lockTextingOwner(tx, userId);
    if (!(await available(userId, tx)))
      throw new AppError("conflict", "Local demo fixture unavailable.");
    const connection = await tx.query.textingConnections.findFirst({
      columns: { id: true },
      where: eq(textingConnections.userId, owner),
    });
    if (!connection) {
      await tx.insert(textingConnections).values({
        id: fixtureConnection,
        userId: owner,
        encryptedPhoneNumber: encryptJson({}, encryptionKey),
        phoneFingerprint: binding,
        phoneLastFour: "0000",
        country: "US",
        state: "disconnected",
        consentVersion: "local-demo-only",
        verifiedAt: now(),
        disconnectedAt: now(),
      });
      const sampleId = "f1000000-0000-4000-8900-000000000002";
      await tx.insert(textMessages).values([
        {
          id: sampleId,
          connectionId: fixtureConnection,
          userId,
          body: "What can you help me review?",
          direction: "inbound",
          senderKind: "human",
          status: "delivered",
          occurredAt: new Date(now().getTime() - 2000),
          occurredAtSource: "nohmi",
        },
        {
          connectionId: fixtureConnection,
          userId,
          body: "I can look through your **tasks**, calendar, mail, and finances. What would you like to check first?",
          direction: "outbound",
          senderKind: "agent",
          status: "sent",
          occurredAt: new Date(now().getTime() - 1000),
          occurredAtSource: "nohmi",
          replyToMessageIds: [sampleId],
        },
      ]);
    }
  }
  const scope = and(
    eq(textMessages.userId, owner),
    eq(textMessages.connectionId, fixtureConnection),
  );
  const jobs = and(
    scope,
    eq(textMessages.direction, "outbound"),
    eq(textMessages.replyKey, replyKey),
  );
  function authorizeHost(credential: string | undefined) {
    const expected = createHmac("sha256", encryptionKey).update(binding).digest("hex");
    if (
      !credential ||
      !/^[0-9a-f]{64}$/.test(credential) ||
      !timingSafeEqual(Buffer.from(credential), Buffer.from(expected))
    )
      throw new AppError("forbidden", "Authorized local host required.");
  }
  async function post(
    userId: string,
    id: string,
    text: string,
    recordOnly = false,
    workspace?: "mail",
  ) {
    return db.transaction(async (tx) => {
      await checkFixture(tx, userId);
      const prior = await tx.query.textMessages.findFirst({
        where: and(scope, eq(textMessages.id, id)),
      });
      if (prior) {
        if (prior.direction !== "inbound" || prior.body !== text)
          throw new AppError("conflict", "This message identifier is already in use.");
        return { id };
      }
      const pending = await tx
        .select({ id: textMessages.id })
        .from(textMessages)
        .where(and(jobs, inArray(textMessages.status, ["queued", "sending"])))
        .limit(5);
      if (!recordOnly && pending.length === 5)
        throw new AppError("conflict", "Wait for your queued messages to finish.");
      if (workspace === "mail") await recordMailDiscussion(tx, userId, text);
      const occurredAt = now();
      await tx.insert(textMessages).values({
        id,
        connectionId: fixtureConnection,
        userId,
        body: text,
        workspaces: workspace ? [workspace] : [],
        direction: "inbound",
        senderKind: "human",
        status: "delivered",
        occurredAt,
        occurredAtSource: "nohmi",
      });
      if (!recordOnly)
        await tx.insert(textMessages).values({
          connectionId: fixtureConnection,
          userId,
          body: "",
          direction: "outbound",
          senderKind: "agent",
          status: "queued",
          occurredAt,
          occurredAtSource: "nohmi",
          replyKey,
          replyToMessageIds: [id],
          workspaces: workspace ? [workspace] : [],
        });
      await tx
        .update(textingConnections)
        .set({ conversationRevision: sql`${textingConnections.conversationRevision}+1` })
        .where(eq(textingConnections.id, fixtureConnection));
      return { id };
    });
  }
  async function claim(userId: string) {
    return db.transaction(async (tx) => {
      await checkFixture(tx, userId);
      const cutoff = new Date(now().getTime() - 540_000);
      const active = await tx.query.textMessages.findFirst({
        where: and(
          jobs,
          eq(textMessages.status, "sending"),
          sql`${textMessages.updatedAt} >= ${cutoff}`,
        ),
      });
      if (active) return null;
      const row = await tx.query.textMessages.findFirst({
        where: and(
          jobs,
          or(
            eq(textMessages.status, "queued"),
            and(eq(textMessages.status, "sending"), lt(textMessages.updatedAt, cutoff)),
          ),
        ),
        orderBy: [asc(textMessages.createdAt), asc(textMessages.id)],
      });
      if (!row) return null;
      const lease = now();
      await tx
        .update(textMessages)
        .set({ status: "sending", updatedAt: lease })
        .where(eq(textMessages.id, row.id));
      return { id: row.id, messageId: row.replyToMessageIds[0], lease: lease.toISOString() };
    });
  }
  async function finish(userId: string, id: string, lease: string, answer: string | null) {
    return db.transaction(async (tx) => {
      await checkFixture(tx, userId);
      const [saved] = await tx
        .update(textMessages)
        .set({
          body: answer ?? "Claude couldn’t finish this reply.",
          status: answer ? "sent" : "failed",
          senderKind: answer ? "agent" : "system",
          occurredAt: now(),
          updatedAt: now(),
        })
        .where(
          and(
            jobs,
            eq(textMessages.id, id),
            eq(textMessages.status, "sending"),
            eq(textMessages.updatedAt, new Date(lease)),
          ),
        )
        .returning({ id: textMessages.id });
      if (!saved) throw new AppError("conflict", "This host claim expired.");
      await tx
        .update(textingConnections)
        .set({ conversationRevision: sql`${textingConnections.conversationRevision}+1` })
        .where(eq(textingConnections.id, fixtureConnection));
      return saved;
    });
  }
  async function notifyDashboard(
    tx: Transaction,
    userId: string,
    kind: "morning" | "weekly" | "plans_changed",
  ) {
    if (!(await available(userId, tx))) return;
    await checkFixture(tx, userId);
    // The shared conversation may be readable by a Texting agent without domain read grants.
    // Keep private brief content on the protected dashboard.
    await tx.insert(textMessages).values({
      connectionId: fixtureConnection,
      userId,
      direction: "outbound",
      senderKind: "agent",
      status: "sent",
      body: dashboardNoticeBodies[kind],
      occurredAt: now(),
      occurredAtSource: "nohmi",
    });
    await tx
      .update(textingConnections)
      .set({ conversationRevision: sql`${textingConnections.conversationRevision}+1` })
      .where(eq(textingConnections.id, fixtureConnection));
  }
  return {
    notifyDashboard,
    available,
    authorizeHost,
    claim,
    finish,
    post,
  };
}
