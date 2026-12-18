import { createHash, randomUUID } from "node:crypto";
import { auditEvents, type Database } from "@personal-os/database";
import type { AccountSetupWorkspace } from "@personal-os/domain";
import { and, eq, inArray, lte, ne, notLike, or, type SQL } from "drizzle-orm";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

export type ReadPrincipal = Pick<Principal, "actorType" | "userId" | "actorId">;
export type Disclosure = {
  operation: string;
  outcome: "allowed" | "denied";
  cutoff: Date;
  scopeRevision: string;
  recordIds: readonly string[];
  fields: readonly string[];
  intentId?: string;
  resultDigest?: string;
  attemptId?: string;
  nextBoundary?: string;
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
        cutoff: cutoff.toISOString(),
        scopeRevision,
        ...(outcome === "allowed"
          ? { fields, recordIds, resultDigest, nextBoundary: disclosure.nextBoundary }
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
    }[];
  } | null>;
};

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
  cutoff: Date,
  access?: ActivityAccess,
): Promise<ActivityScope | null> {
  if (!principal.scopes.has("audit:read")) return null;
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
    eligible = or(
      ...sources.map((s) =>
        and(
          eq(auditEvents.entityType, s.entityType),
          inArray(auditEvents.entityId, [...s.entityIds]),
        ),
      ),
    );
    if (!eligible) return null;
    revision = digest([account.revision, grants.revision, sources]);
  }
  const predicate = and(
    eq(auditEvents.userId, principal.userId),
    lte(auditEvents.createdAt, cutoff),
    principal.actorType === "user" ? undefined : notLike(auditEvents.action, "knowledge.%"),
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

type ActivityRequest = {
  operation: "activity.read" | "activity.volume";
  cutoff: Date;
  access: ActivityAccess | undefined;
  // null denotes an invalid continuation. Only caller-owned receipts supply a revision.
  resume?: { intentId: string; scopeRevision: string } | null | undefined;
};

export async function readActivity<T>(
  db: Database,
  principal: Principal,
  { operation, cutoff, access, resume }: ActivityRequest,
  collect: (
    tx: Database,
    predicate: SQL,
    attemptId: string,
  ) => Promise<{
    value: T;
    fields: string[];
    recordIds: string[];
    nextBoundary?: string;
  }>,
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
      const scope = await activityScope(tx, principal, cutoff, access);
      if (!scope || resume === null || (resume && resume.scopeRevision !== scope.revision))
        return deny();
      const { value, ...manifest } = await collect(tx, scope.predicate, attemptId);
      if (access) {
        await access.lockAuthority(tx, principal);
        const current = await activityScope(tx, principal, cutoff, access);
        if (current?.revision !== scope.revision) return deny();
      }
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
  if (!result) throw new AppError("forbidden", "Activity access changed. Start a new request.");
  return result.value;
}
