import { createHash } from "node:crypto";
import {
  type Database,
  type EncryptedCredentials,
  financeAccounts,
  financeBalanceSnapshots as snapshots,
} from "@personal-os/database";
import { and, asc, eq, gt, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "../errors.js";
import { decryptJson, encryptJson } from "../security.js";
import type { Principal } from "../types.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Authority = {
  entitlements: {
    userId: string;
    revision: number;
    workspaces: readonly ("calendar" | "tasks" | "mail" | "finances")[];
  } | null;
  /** Must change on grant, source or retention/erasure changes, even if later restored. */
  scopeRevision: string;
  accountIds: readonly string[];
  /** Each field is mandatory. Only explicit null means no time limit. Use the
   * earliest applicable credential, consent and source/export grant deadlines. */
  credentialExpiresAt: Date | null;
  consentExpiresAt: Date | null;
  grantExpiresAt: Date | null;
  /** Every selected account must have this exact interval. Reject unsupported mixed bounds. */
  observations: { kind: "all" } | { kind: "range"; start: Date; endExclusive: Date };
  cutoff: Date;
};

// Insert only, unique on (key, index), in the caller's transaction. At expiry, erasure or
// invalidation purge ciphertext and retain only the consumed key so a retry cannot recreate it.
// Invalidation must also consume the key after an incomplete staging transaction rolls back.
// Index -1 holds the manifest. Concurrent attempts cannot overwrite a committed snapshot.
export type BalanceExportStore = {
  put(
    tx: Tx,
    key: string,
    index: number,
    part: EncryptedCredentials,
    expiresAt: Date,
    userId: string,
  ): Promise<void>;
  get(tx: Tx, key: string, index: number): Promise<EncryptedCredentials | "invalidated" | null>;
  invalidate(tx: Tx, key: string): Promise<void>;
};

type Dependencies = {
  db: Database;
  now(): Date;
  encryptionKey: string;
  store: BalanceExportStore;
  /**
   * Require current export authority for this actor and the exact source accounts, including
   * retention restrictions. Return null entitlements on denial. A read scope alone never grants
   * export. Lock the authoritative entitlement, grant and erasure revision rows FOR SHARE through
   * commit. Writers must update those same rows. Under repeatable read, a concurrent change must
   * abort the transaction, so an advisory lock followed by a snapshot read is insufficient.
   */
  authorize(tx: Tx, principal: Principal): Promise<Authority>;
  recordDisclosure(
    tx: Tx,
    principal: Principal,
    disclosure: {
      intentId?: string;
      resultDigest?: string;
      operation: string;
      outcome: "allowed" | "denied" | "failed";
      cutoff: Date;
      scopeRevision: string;
      recordIds: readonly string[];
      fields: readonly string[];
    },
  ): Promise<void>;
};

function deadline(value: Date | null) {
  if (value === null) return Infinity;
  return value instanceof Date ? value.getTime() : Number.NaN;
}

const pageSize = 250;
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const projection = {
  id: snapshots.id,
  accountId: snapshots.accountId,
  observedOn: snapshots.observedOn,
  observedAt: sql<string>`to_char(${snapshots.observedAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  createdAt: sql<string>`to_char(${snapshots.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  // The database column is bigint. Never round cents through a JavaScript number.
  balanceCents: sql<string | null>`${snapshots.balanceCents}::text`,
  currencyCode: snapshots.currencyCode,
};

function readPart(tx: Tx, userId: string, scope: Authority, after?: string) {
  return tx
    .select(projection)
    .from(snapshots)
    .innerJoin(
      financeAccounts,
      and(eq(financeAccounts.id, snapshots.accountId), eq(financeAccounts.userId, userId)),
    )
    .where(
      and(
        eq(snapshots.userId, userId),
        inArray(snapshots.accountId, [...scope.accountIds]),
        lte(snapshots.createdAt, scope.cutoff),
        scope.observations.kind === "range"
          ? and(
              gte(snapshots.observedAt, scope.observations.start),
              lt(snapshots.observedAt, scope.observations.endExclusive),
            )
          : undefined,
        after ? gt(snapshots.id, after) : undefined,
      ),
    )
    .orderBy(asc(snapshots.id))
    .limit(pageSize + 1);
}

type Records = Awaited<ReturnType<typeof readPart>>;
type Manifest = {
  version: 1;
  id: string;
  cutoff: string;
  expiresAt: string;
  parts: { count: number; sha256: string }[];
};
type StoredManifest = { key: string; scope: string; manifest: Manifest };
const manifestIndex = -1;

function scopeKey(principal: Principal, authority: Authority) {
  const { entitlements, accountIds, scopeRevision } = authority;
  if (
    (principal.actorType === "user" && principal.actorId !== principal.userId) ||
    !principal.scopes.has("finances:read") ||
    entitlements?.userId !== principal.userId ||
    !entitlements.workspaces.includes("finances") ||
    !scopeRevision
  )
    return null;
  const period = authority.observations;
  if (period?.kind !== "all" && !(period?.kind === "range" && period.start < period.endExclusive))
    return null;
  return digest([
    entitlements.revision,
    scopeRevision,
    [...accountIds].sort(),
    period.kind === "all" ? "all" : [period.start, period.endExclusive],
  ]);
}

function storageKey(principal: Principal, id: string) {
  return digest([
    "finance.balance.export.v1",
    principal.userId,
    principal.actorType,
    principal.actorId,
    id,
  ]);
}

// The external UUID is a retry key scoped to one actor. Activity groups on the
// intent alone, so use a distinct namespace from the encrypted storage key.
function receiptIntent(principal: Principal, id: string) {
  return digest([
    "finance.balance.export.intent.v1",
    principal.userId,
    principal.actorType,
    principal.actorId,
    id,
  ]);
}

type Access = {
  tx: Tx;
  key: string;
  scope: string;
  grant: Authority;
  manifest: Manifest | null;
  expiresAt: Date;
  requireLive(): void;
  record(records: Records, cutoff: Date): Promise<string>;
};

function unseal<T>(value: EncryptedCredentials, encryptionKey: string) {
  try {
    return decryptJson<T>(value, encryptionKey);
  } catch {
    // A damaged part must commit a redacted failure and invalidate the whole snapshot.
    return null;
  }
}

export function createBalanceExport({
  db,
  now,
  encryptionKey,
  store,
  authorize,
  recordDisclosure,
}: Dependencies) {
  async function access<T extends object>(
    principal: Principal,
    id: string,
    operation: "create" | "retrieve",
    work: (context: Access) => Promise<T | "failed" | "missing">,
  ) {
    z.uuid().parse(id);
    const key = storageKey(principal, id);
    // Row locks protect against revocation but cannot stop the clock. Snapshot
    // the deadlines once. Never extend one while awaiting storage or a receipt.
    let validUntil = Number.NaN;
    let denialCutoff: Date | undefined;
    let verifiedIntent: string | undefined;
    let action = `finance.balance.export.${operation}`;
    const expired = new Error("Export authority expired");
    const requireLive = () => {
      if (!(now().getTime() < validUntil)) throw expired;
    };
    try {
      const result = await db.transaction(
        async (tx) => {
          const grant = await authorize(tx, principal);
          denialCutoff = grant.cutoff;
          validUntil = Math.min(
            now().getTime() + 3_600_000,
            deadline(grant.credentialExpiresAt),
            deadline(grant.consentExpiresAt),
            deadline(grant.grantExpiresAt),
          );
          requireLive();
          const scope = scopeKey(principal, grant);
          const base = {
            operation: action,
            scopeRevision: grant.scopeRevision,
          };
          async function stop(reason: "denied" | "failed" | "missing", verified?: Manifest) {
            // An invalid part number cannot invalidate a legitimate snapshot.
            if (reason !== "missing") await store.invalidate(tx, key);
            await recordDisclosure(tx, principal, {
              ...base,
              // Only a verified, authorized manifest may link a failed part to the original intent.
              ...(reason === "failed" && verified
                ? { intentId: receiptIntent(principal, verified.id) }
                : {}),
              cutoff: verified ? new Date(verified.cutoff) : grant.cutoff,
              outcome: reason === "failed" ? "failed" : "denied",
              recordIds: [],
              fields: [],
            });
            return null;
          }
          if (!scope) return stop("denied");
          const sealed = await store.get(tx, key, manifestIndex);
          requireLive();
          if (sealed === "invalidated") return stop("denied");
          let manifest: Manifest | null = null;
          if (sealed) {
            const saved = unseal<StoredManifest>(sealed, encryptionKey);
            if (!saved || saved.key !== key || saved.manifest?.id !== id) return stop("failed");
            manifest = saved.manifest;
            if (saved.scope !== scope || !(Date.parse(manifest.cutoff) <= grant.cutoff.getTime()))
              return stop("denied");
            // Only carry snapshot metadata into a denial after verifying ownership and scope.
            denialCutoff = new Date(manifest.cutoff);
            verifiedIntent = receiptIntent(principal, manifest.id);
            validUntil = Math.min(validUntil, Date.parse(manifest.expiresAt));
            if (operation === "create") action = "finance.balance.export.resume";
            requireLive();
          } else if (operation === "create" && sealed === null) {
            // Only an authorized first staging may establish an intent for an unused key.
            verifiedIntent = receiptIntent(principal, id);
          }
          const output = await work({
            tx,
            grant,
            key,
            scope,
            manifest,
            expiresAt: new Date(validUntil),
            requireLive,
            async record(records, cutoff) {
              const resultDigest = digest(records);
              requireLive();
              await recordDisclosure(tx, principal, {
                ...base,
                intentId: receiptIntent(principal, id),
                cutoff,
                outcome: "allowed",
                resultDigest,
                recordIds: records.map((row) => row.id),
                fields: Object.keys(projection),
              });
              requireLive();
              return resultDigest;
            },
          });
          requireLive();
          if (output === "failed" && manifest) return stop("failed", manifest);
          if (typeof output === "string") return stop(output);
          return output;
        },
        { isolationLevel: "repeatable read" },
      );
      if (result) {
        // Commit itself can block. Withhold even an already committed part.
        requireLive();
        return result;
      }
    } catch (error) {
      if (error !== expired || !denialCutoff) throw error;
      // Abort tentative writes and allowed receipts first. The denial and
      // invalidation must survive that rollback, even for a partially staged key.
      const deniedAt = denialCutoff;
      await db.transaction(async (tx) => {
        await store.invalidate(tx, key);
        await recordDisclosure(tx, principal, {
          operation: action,
          ...(verifiedIntent ? { intentId: verifiedIntent } : {}),
          cutoff: deniedAt,
          scopeRevision: "expired",
          outcome: "denied",
          fields: [],
          recordIds: [],
        });
      });
    }
    throw new AppError("forbidden", "This balance export is unavailable. Start a new export.");
  }

  return {
    /** Retry with the same caller-generated request ID. An intentional refresh uses a new ID. */
    create(principal: Principal, id: string) {
      return access(
        principal,
        id,
        "create",
        async ({ tx, key, scope, grant, manifest, record, expiresAt, requireLive }) => {
          if (manifest) {
            const resultDigest = digest(manifest);
            requireLive();
            await recordDisclosure(tx, principal, {
              operation: "finance.balance.export.resume",
              intentId: receiptIntent(principal, id),
              scopeRevision: grant.scopeRevision,
              cutoff: new Date(manifest.cutoff),
              outcome: "allowed",
              fields: Object.keys(manifest),
              recordIds: [id],
              resultDigest,
            });
            return manifest;
          }
          const parts: Manifest["parts"] = [];
          let after: string | undefined;
          do {
            const rows = await readPart(tx, principal.userId, grant, after);
            requireLive();
            const records = rows.slice(0, pageSize);
            after = rows.length > pageSize ? records.at(-1)?.id : undefined;
            const sha256 = await record(records, grant.cutoff);
            await store.put(
              tx,
              key,
              parts.length,
              encryptJson(records, encryptionKey),
              expiresAt,
              principal.userId,
            );
            requireLive();
            parts.push({ count: records.length, sha256 });
          } while (after);
          const created: Manifest = {
            id,
            version: 1,
            cutoff: grant.cutoff.toISOString(),
            expiresAt: expiresAt.toISOString(),
            parts,
          };
          const stored: StoredManifest = { key, scope, manifest: created };
          await store.put(
            tx,
            key,
            manifestIndex,
            encryptJson(stored, encryptionKey),
            expiresAt,
            principal.userId,
          );
          return created;
        },
      );
    },
    retrieve(principal: Principal, id: string, index: number) {
      z.int().nonnegative().parse(index);
      return access<{ cutoff: string; records: Records; next: number | null }>(
        principal,
        id,
        "retrieve",
        async ({ tx, key, manifest, record, requireLive }) => {
          const descriptor = manifest?.parts[index];
          if (!manifest || !descriptor) return "missing";
          const part = await store.get(tx, key, index);
          requireLive();
          if (!part || part === "invalidated") return "failed";
          const records = unseal<Records>(part, encryptionKey);
          if (!records || digest(records) !== descriptor.sha256) return "failed";
          await record(records, new Date(manifest.cutoff));
          return {
            cutoff: manifest.cutoff,
            records,
            next: index + 1 < manifest.parts.length ? index + 1 : null,
          };
        },
      );
    },
  };
}
