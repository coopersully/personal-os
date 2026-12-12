import { createHash } from "node:crypto";
import { type Database, financePlaidLinkIntents as intents, sessions } from "@personal-os/database";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

const linkTtl = 30 * 60_000;
const claimTtl = 2 * 60_000;
const retention = 24 * 60 * 60_000;

function wrongSession() {
  return new AppError(
    "forbidden",
    "This bank sign-in belongs to a different session. Start a new connection.",
    { recovery: "restart_connection" },
  );
}
function restart() {
  return new AppError(
    "conflict",
    "This bank sign-in ended. Check Accounts and start a new connection if needed.",
    { recovery: "restart_connection" },
  );
}

export function requireLinkSession(principal: Principal) {
  if (
    principal.actorType !== "user" ||
    principal.actorId !== principal.userId ||
    !principal.sessionId
  )
    throw wrongSession();
  return principal.sessionId;
}

export async function issueDirectLinkIntent(db: Database, principal: Principal, at: Date) {
  const [row] = await db
    .insert(intents)
    .values({
      userId: principal.userId,
      sessionId: requireLinkSession(principal),
      expiresAt: new Date(at.getTime() + linkTtl),
    })
    .returning({ id: intents.id });
  if (!row) throw new AppError("service_unavailable", "Could not start bank sign-in.");
  return row.id;
}

// The durable claim precedes the single-use provider call. Never recycle it:
// a crashed worker may have consumed the token without saving the response.
export async function claimDirectLink(
  db: Database,
  principal: Principal,
  input: { intentId: string; publicToken: string },
  now: () => Date,
) {
  const sessionId = requireLinkSession(principal);
  const digest = createHash("sha256").update(input.publicToken).digest("hex");
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(intents)
      .where(
        and(
          eq(intents.id, input.intentId),
          eq(intents.userId, principal.userId),
          eq(intents.sessionId, sessionId),
        ),
      )
      .for("update");
    if (!row) throw wrongSession();
    const [session] = await tx
      .select({ expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, principal.userId)))
      .for("share");
    if (!session || session.expiresAt <= now()) throw wrongSession();
    if (row.claimedAt) {
      if (row.publicTokenDigest !== digest || row.failedAt || row.expiresAt <= now())
        throw restart();
      if (row.retainedAt) return "replay" as const;
      if (row.claimedAt.getTime() + claimTtl <= now().getTime()) throw restart();
      throw new AppError(
        "conflict",
        "This bank sign-in is already being saved. Check Accounts for its status.",
        { connectionId: row.id, recovery: "check_connection" },
      );
    }
    // The unique database key is the final backstop. Serialize matching
    // digests across distinct intents to turn a collision into a safe restart.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${"plaid-public:" + digest},0))`,
    );
    const [other] = await tx
      .select({ id: intents.id })
      .from(intents)
      .where(eq(intents.publicTokenDigest, digest))
      .limit(1);
    const at = now();
    if (other || row.expiresAt <= at || session.expiresAt <= at) throw restart();
    await tx
      .update(intents)
      .set({
        publicTokenDigest: digest,
        claimedAt: at,
        expiresAt: new Date(at.getTime() + retention),
      })
      .where(eq(intents.id, row.id));
    return "claimed" as const;
  });
}

export async function endUncertainExchange(db: Database, id: string, userId: string, at: Date) {
  await db
    .update(intents)
    .set({ failedAt: at })
    .where(
      and(
        eq(intents.id, id),
        eq(intents.userId, userId),
        isNull(intents.retainedAt),
        isNull(intents.failedAt),
      ),
    );
}

// Runs in the transaction that inserts the encrypted connection receipt.
// A retry following a lost commit response may see the retained marker.
export async function markDirectLinkRetained(
  tx: Pick<Database, "select" | "update">,
  id: string,
  userId: string,
  now: () => Date,
) {
  const [row] = await tx
    .select()
    .from(intents)
    .where(and(eq(intents.id, id), eq(intents.userId, userId)))
    .for("update");
  if (row?.retainedAt) return false;
  if (!row?.claimedAt || row.failedAt || row.claimedAt.getTime() + claimTtl <= now().getTime())
    throw restart();
  await tx.update(intents).set({ retainedAt: now() }).where(eq(intents.id, id));
  return true;
}

export async function pruneDirectLinks(db: Database, at: Date) {
  const due = lte(intents.expiresAt, at);
  const page = db
    .select({ id: intents.id })
    .from(intents)
    .where(due)
    .orderBy(intents.expiresAt)
    .limit(100);
  await db.delete(intents).where(and(due, sql`${intents.id} in (${page})`));
}
