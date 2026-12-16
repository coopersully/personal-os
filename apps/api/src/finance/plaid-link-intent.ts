import { createHash, randomUUID } from "node:crypto";
import { ConnectorError, type PlaidConnector } from "@personal-os/connectors";
import { type Database, financePlaidLinkIntents as intents, sessions } from "@personal-os/database";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { decryptJson, encryptJson } from "../security.js";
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
// Only the initial response includes account identities. Replaying a
// preflight rejection uses the terminal flag, never client metadata.
export class DirectLinkDuplicateError extends AppError {
  constructor(accountIds?: string[]) {
    super("conflict", "These bank accounts are already connected. Review your existing accounts.", {
      reason: "duplicate_bank_accounts",
      recovery: "review_existing_accounts",
      ...(accountIds ? { accountIds } : {}),
    });
  }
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

function fingerprint(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueDirectLinkIntent(
  db: Database,
  principal: Principal,
  at: Date,
  linkToken: string,
  key: string,
) {
  const identity = {
    id: randomUUID(),
    userId: principal.userId,
    sessionId: requireLinkSession(principal),
  };
  const [row] = await db
    .insert(intents)
    .values({
      ...identity,
      encryptedLinkToken: encryptJson({ ...identity, linkToken }, key),
      linkTokenDigest: fingerprint(linkToken),
      expiresAt: new Date(at.getTime() + linkTtl),
    })
    .onConflictDoNothing({ target: intents.linkTokenDigest })
    .returning({ id: intents.id });
  if (!row) throw new AppError("service_unavailable", "Could not start bank sign-in.");
  return row.id;
}

function verificationUnavailable(transient = false) {
  return new AppError("service_unavailable", "Bank sign-in could not be verified.", {
    recovery: transient ? "verification_delayed" : "verification_unavailable",
  });
}

// The SDK callback alone cannot prove which Link minted a public token.
// Query Plaid with the encrypted server-issued origin, outside database locks.
async function verifyOrigin(
  row: typeof intents.$inferSelect,
  publicToken: string,
  plaid: PlaidConnector,
  key: string,
) {
  if (!row.encryptedLinkToken || !plaid.getHostedLinkResult) throw verificationUnavailable();
  let origin: { id: string; userId: string; sessionId: string; linkToken: string };
  try {
    origin = decryptJson(row.encryptedLinkToken, key);
  } catch {
    throw verificationUnavailable();
  }
  if (
    origin?.id !== row.id ||
    origin.userId !== row.userId ||
    origin.sessionId !== row.sessionId ||
    typeof origin.linkToken !== "string" ||
    fingerprint(origin.linkToken) !== row.linkTokenDigest
  )
    throw verificationUnavailable();
  let tokens: string[];
  try {
    tokens = (await plaid.getHostedLinkResult(origin.linkToken)).publicTokens;
  } catch (error) {
    throw verificationUnavailable(error instanceof ConnectorError && error.disposition === "retry");
  }
  if (!tokens.length) throw verificationUnavailable(true);
  if (tokens.length !== 1 || tokens[0] !== publicToken) throw restart();
}

// The durable claim precedes the single-use provider call. Never recycle it:
// a crashed worker may have consumed the token without saving the response.
export async function claimDirectLink(
  db: Database,
  principal: Principal,
  input: { intentId: string; publicToken: string },
  now: () => Date,
  plaid: PlaidConnector,
  key: string,
) {
  const sessionId = requireLinkSession(principal);
  const digest = fingerprint(input.publicToken);
  // Recheck the locked intent and live session after the provider read. A
  // concurrent exchange may already have retained a receipt, or signed out.
  const check = (verifiedOrigin?: string) =>
    db.transaction(async (tx) => {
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
        if (row.publicTokenDigest !== digest || row.expiresAt <= now()) throw restart();
        if (row.failedAt) {
          if (row.duplicateAccounts) throw new DirectLinkDuplicateError();
          throw restart();
        }
        if (row.retainedAt) return "replay" as const;
        if (row.claimedAt.getTime() + claimTtl <= now().getTime()) throw restart();
        throw new AppError(
          "conflict",
          "This bank sign-in is already being saved. Check Accounts for its status.",
          { connectionId: row.id, recovery: "check_connection" },
        );
      }
      if (row.expiresAt <= now()) throw restart();
      if (verifiedOrigin === undefined) return row;
      if (verifiedOrigin !== row.linkTokenDigest) throw restart();
      // The unique database key is the final backstop. Serialize matching
      // digests across distinct intents to turn a collision into a safe restart.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`plaid-public:${digest}`},0))`,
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
          encryptedLinkToken: null,
          publicTokenDigest: digest,
          claimedAt: at,
          expiresAt: new Date(at.getTime() + retention),
        })
        .where(eq(intents.id, row.id));
      return "claimed" as const;
    });
  const intent = await check();
  if (typeof intent === "string") return intent;
  await verifyOrigin(intent, input.publicToken, plaid, key);
  const result = await check(intent.linkTokenDigest);
  if (typeof result !== "string") throw restart();
  return result;
}

export async function failDirectLink(
  db: Database,
  id: string,
  userId: string,
  at: Date,
  cause: unknown,
) {
  await db
    .update(intents)
    .set({ failedAt: at, duplicateAccounts: cause instanceof DirectLinkDuplicateError })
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
