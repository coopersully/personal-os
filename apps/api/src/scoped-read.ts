import { createHash, randomUUID } from "node:crypto";
import { accessTokens, auditEvents, type Database, sessions, users } from "@personal-os/database";
import type { AccountSetupWorkspace } from "@personal-os/domain";
import { and, eq, gte, inArray, lt, ne, notLike, or, type SQL, sql } from "drizzle-orm";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

export type ReadPrincipal = Pick<Principal, "actorType" | "userId" | "actorId">;
export type Disclosure = {
  operation: string;
  outcome: "allowed" | "denied" | "failed";
  cutoff: Date | string;
  scopeRevision: string;
  recordIds: readonly string[];
  fields: readonly string[];
  intentId?: string;
  resultDigest?: string;
  attemptId?: string;
  nextBoundary?: string;
  membership?: string;
};

/** Never publish until this insert commits. A denied read must commit before throwing. */
export async function recordDisclosure(
  tx: Pick<Database, "insert">,
  principal: ReadPrincipal,
  disclosure: Disclosure,
): Promise<void> {
  const { operation, outcome, cutoff, scopeRevision, intentId, fields, recordIds, resultDigest } =
    disclosure;
  const [receipt] = await tx
    .insert(auditEvents)
    .values({
      id: disclosure.attemptId ?? randomUUID(),
      userId: principal.userId,
      actorType: principal.actorType,
      actorId: principal.actorId,
      requestId: intentId ?? randomUUID(),
      action: operation,
      entityId: randomUUID(),
      entityType: "disclosure",
      after: {
        outcome,
        cutoff: typeof cutoff === "string" ? cutoff : cutoff.toISOString(),
        scopeRevision,
        ...(outcome === "allowed"
          ? {
              fields,
              recordIds,
              resultDigest,
              nextBoundary: disclosure.nextBoundary,
              membership: disclosure.membership,
            }
          : {}),
      },
    })
    .returning({ id: auditEvents.id });
  if (!receipt) throw new AppError("service_unavailable", "The read could not be recorded.");
}

// F8 owns the account projection. Only the domain resolver can translate a source
// grant into eligible audit targets. Never infer authority from an action prefix.
export type ActivityAccess = {
  /** Fence entitlement, connection and source changes until this transaction commits.
   * Acquire the same locks as revocation before the final READ COMMITTED lookup. */
  lockAuthority(tx: Database, principal: Principal): Promise<void>;
  getAccountEntitlements(
    db: Database,
    userId: string,
  ): Promise<{
    userId: string;
    revision: number;
    workspaces: readonly AccountSetupWorkspace[];
  } | null>;
  getSourceGrants(
    db: Database,
    principal: Principal,
  ): Promise<{
    revision: number;
    sources: readonly {
      workspace: AccountSetupWorkspace;
      entityType: string;
      entityIds: readonly string[];
      observations: { kind: "all" } | { kind: "range"; start: Date; endExclusive: Date };
    }[];
  } | null>;
};

/** Audit events use PostgreSQL defaultNow. Use the same clock and precision for
 * their window, independently of the authentication clock. Only a trusted
 * server-side caller may pin a prior cutoff across services. */
export async function activityWindow(db: Database, days: number, cutoff?: string) {
  const at = cutoff === undefined ? sql`statement_timestamp()` : sql`${cutoff}::timestamptz`;
  const { rows } = await db.execute<{ since: string; until: string }>(sql`
    select to_char((${at} - ${days} * interval '24 hours') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as since,
           to_char(${at} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as until`);
  const window = rows[0];
  if (!window) throw new AppError("service_unavailable", "Activity history is unavailable.");
  return window;
}

type ActivityScope = {
  revision: string;
  predicate: SQL;
};

export function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function activityScope(
  db: Database,
  principal: Principal,
  cutoff: string,
  access?: ActivityAccess,
): Promise<ActivityScope | null> {
  // Until the entitlement producer is connected, preserve the existing audit:read
  // metadata contract. A configured producer returning no decision always denies.
  let revision = "audit:read";
  let eligible: SQL | undefined;
  if (access) {
    const account = await access.getAccountEntitlements(db, principal.userId);
    if (!account || account.userId !== principal.userId || !account.workspaces.length) return null;
    const grants = await access.getSourceGrants(db, principal);
    if (!grants) return null;
    const sources = grants.sources.filter((s) => account.workspaces.includes(s.workspace));
    if (
      sources.some(
        (s) =>
          s.observations?.kind !== "all" &&
          (s.observations?.kind !== "range" ||
            !(s.observations.start < s.observations.endExclusive)),
      )
    )
      return null;
    eligible = or(
      ...sources.map((s) =>
        and(
          eq(auditEvents.entityType, s.entityType),
          inArray(auditEvents.entityId, [...s.entityIds]),
          s.observations.kind === "range"
            ? and(
                gte(auditEvents.createdAt, s.observations.start),
                lt(auditEvents.createdAt, s.observations.endExclusive),
              )
            : undefined,
        ),
      ),
    );
    if (!eligible) return null;
    revision = digest([account.revision, grants.revision, sources]);
  }
  const predicate = and(
    eq(auditEvents.userId, principal.userId),
    sql`${auditEvents.createdAt} <= ${cutoff}::timestamptz`,
    principal.actorType === "user" ? undefined : notLike(auditEvents.action, "knowledge.%"),
    // A page hidden from agents leaves no trace for them, not even that it was edited.
    principal.actorType === "user" ? undefined : notLike(auditEvents.action, "note.%"),
    // Which storage a person has is theirs until they turn it on for agents, and Google never is.
    principal.actorType === "user" ? undefined : notLike(auditEvents.action, "cloud_storage.%"),
    // Receipt manifests are protected evidence. In particular, a previous
    // disclosure must never re-expose identifiers after the source is revoked.
    principal.actorType === "user" && !access
      ? undefined
      : ne(auditEvents.entityType, "disclosure"),
    eligible,
  );
  if (!predicate) throw new Error("Missing activity predicate");
  return { revision, predicate };
}

// Lock in account → credential order, matching account removal. A successful
// fence protects against concurrent sign-out, revocation and scope narrowing;
// time still advances, so recheck expiry immediately before journaling.
async function lockCredential(tx: Database, principal: Principal) {
  if (!principal.scopes.has("audit:read")) return null;
  const [owner] = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, principal.userId))
    .for("key share");
  if (!owner) return null;
  if (principal.actorType === "user") {
    if (!principal.sessionId || principal.actorId !== owner.id) return null;
    const [session] = await tx
      .select({ expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(and(eq(sessions.id, principal.sessionId), eq(sessions.userId, owner.id)))
      .for("share");
    return session;
  }
  if (!principal.authorizationConnectionId) return null;
  const [token] = await tx
    .select({
      expiresAt: accessTokens.expiresAt,
      revokedAt: accessTokens.revokedAt,
      scopes: accessTokens.scopes,
    })
    .from(accessTokens)
    .where(
      and(
        eq(accessTokens.userId, owner.id),
        eq(accessTokens.id, principal.actorId),
        eq(accessTokens.authorizationConnectionId, principal.authorizationConnectionId),
      ),
    )
    .for("share");
  return token && !token.revokedAt && token.scopes.includes("audit:read") ? token : null;
}

type ActivityRequest = {
  now: () => Date;
  operation: "activity.read" | "activity.volume";
  cutoff: string;
  access: ActivityAccess | undefined;
  // null denotes an invalid continuation. Only caller-owned receipts supply a revision.
  resume?: { intentId: string; scopeRevision: string } | null | undefined;
};

export async function readActivity<T>(
  db: Database,
  principal: Principal,
  { operation, cutoff, access, resume, now }: ActivityRequest,
  collect: (
    tx: Database,
    predicate: SQL,
    attemptId: string,
  ) => Promise<{
    value: T;
    fields: string[];
    recordIds: string[];
    nextBoundary?: string;
    membership?: string;
  } | null>,
): Promise<T> {
  const attemptId = randomUUID();
  const intentId = resume?.intentId ?? randomUUID();
  const attempt = { operation, cutoff, intentId, attemptId };
  const result = await db.transaction(
    async (tx) => {
      async function deny() {
        await recordDisclosure(tx, principal, {
          ...attempt,
          scopeRevision: "denied",
          outcome: "denied",
          fields: [],
          recordIds: [],
        });
        return null;
      }
      const credential = await lockCredential(tx, principal);
      if (!credential || (credential.expiresAt && credential.expiresAt <= now())) return deny();
      const scope = await activityScope(tx, principal, cutoff, access);
      if (!scope || resume === null || (resume && resume.scopeRevision !== scope.revision))
        return deny();
      const predicate = sql`(${scope.predicate}) AND NOT (${auditEvents.entityType} = 'disclosure' AND ${auditEvents.requestId} = ${intentId})`;
      const page = await collect(tx, predicate, attemptId);
      if (!page) return deny();
      const { value, ...manifest } = page;
      if (access) {
        await access.lockAuthority(tx, principal);
        const current = await activityScope(tx, principal, cutoff, access);
        if (current?.revision !== scope.revision) return deny();
      }
      if (credential.expiresAt && credential.expiresAt <= now()) return deny();
      await recordDisclosure(tx, principal, {
        ...attempt,
        ...manifest,
        outcome: "allowed",
        scopeRevision: scope.revision,
        resultDigest: digest(value),
      });
      return { value };
    },
    { isolationLevel: "read committed" },
  );
  // Throwing inside the transaction would discard the denial receipt.
  if (!result) throw new AppError("forbidden", "Activity or access changed. Start a new request.");
  return result.value;
}
