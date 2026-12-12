import { type ClientSessionScope, sameClientSessionScope } from "../session/scope.js";

/*
 * Cache policy every shared cached resource declares (NOH-75).
 *
 * - sensitivity: `public` needs no account; `account` is private to one account;
 *   `financial` is private and must never leave memory without an approved encrypted
 *   store; `message-content` (Mail bodies, recipients, attachment names) is memory-only
 *   and discarded as soon as no view observes it.
 * - owner: `account` resources are keyed by account and server and discarded with the
 *   session; `installation` resources (updater status, device preferences) survive it.
 * - storage: `memory` stays in the query cache; `device-cache` may be written by an
 *   approved persister after the schema and scope checks below.
 * - freshness: how long a read counts as fresh and how long an unobserved entry stays.
 * - schemaVersion: a persisted copy with another version is discarded, never migrated
 *   in place.
 */

export const RESOURCE_SENSITIVITIES = [
  "public",
  "account",
  "financial",
  "message-content",
] as const;
export type ResourceSensitivity = (typeof RESOURCE_SENSITIVITIES)[number];
export type ResourceOwner = "account" | "installation";
export type ResourceStorage = "memory" | "device-cache";

export type ResourcePolicy = Readonly<{
  name: string;
  sensitivity: ResourceSensitivity;
  owner: ResourceOwner;
  storage: ResourceStorage;
  freshness: Readonly<{ staleTimeMs: number; gcTimeMs: number; maxPersistedAgeMs?: number }>;
  schemaVersion: number;
}>;

export class ResourcePolicyError extends Error {
  public constructor(name: string, problem: string) {
    super(`Resource policy "${name}" ${problem}`);
    this.name = "ResourcePolicyError";
  }
}

/** Validates and freezes a policy; invalid combinations fail at module load. */
export function defineResourcePolicy(policy: ResourcePolicy): ResourcePolicy {
  const fail = (problem: string) => {
    throw new ResourcePolicyError(policy.name, problem);
  };
  if (!policy.name) fail("needs a name.");
  if (!Number.isInteger(policy.schemaVersion) || policy.schemaVersion < 1)
    fail("needs a positive integer schemaVersion.");
  const { staleTimeMs, gcTimeMs, maxPersistedAgeMs } = policy.freshness;
  if (!(staleTimeMs >= 0) || !(gcTimeMs >= 0)) fail("needs non-negative freshness times.");
  if (policy.sensitivity === "message-content") {
    if (policy.storage !== "memory") fail("holds message content, which is memory-only.");
    if (gcTimeMs !== 0) fail("holds message content, which is discarded when unobserved.");
    if (policy.owner !== "account") fail("holds message content, which belongs to an account.");
  }
  if (policy.sensitivity === "financial" && policy.storage !== "memory")
    fail("holds financial data, which needs an approved encrypted store first.");
  if (policy.owner === "installation" && policy.sensitivity !== "public")
    fail("is installation-owned, so it may not hold private account data.");
  if (policy.storage === "device-cache" && !(maxPersistedAgeMs && maxPersistedAgeMs > 0))
    fail("is persisted, so it needs a maxPersistedAgeMs.");
  return Object.freeze({ ...policy, freshness: Object.freeze({ ...policy.freshness }) });
}

/** Query `meta` describing a resource; web's `sessionIndependent` flag is derived. */
export function resourceQueryMeta(policy: ResourcePolicy) {
  return {
    resource: policy,
    ...(policy.owner === "installation" ? { sessionIndependent: true as const } : {}),
  };
}

function policyFromMeta(meta: unknown): ResourcePolicy | null {
  if (typeof meta !== "object" || meta === null) return null;
  const resource = (meta as { resource?: unknown }).resource;
  return typeof resource === "object" && resource !== null ? (resource as ResourcePolicy) : null;
}

/**
 * Dehydration predicate for any query persister. Only resources that declared
 * `device-cache` qualify; undeclared, message, financial and memory resources never do.
 */
export function shouldPersistQuery(query: { meta?: unknown }): boolean {
  const policy = policyFromMeta(query.meta);
  return (
    !!policy &&
    policy.storage === "device-cache" &&
    policy.sensitivity !== "message-content" &&
    policy.sensitivity !== "financial"
  );
}

export type PersistedResource = Readonly<{
  schemaVersion: number;
  savedAt: number;
  scope: ClientSessionScope | null;
}>;

/**
 * Whether a persisted copy may hydrate the cache now: same schema, within its maximum
 * age, and for account resources the same account and server as the current session.
 */
export function acceptsPersistedResource(
  policy: ResourcePolicy,
  persisted: PersistedResource,
  context: { now: number; currentScope: ClientSessionScope | null },
): boolean {
  if (policy.storage !== "device-cache") return false;
  if (persisted.schemaVersion !== policy.schemaVersion) return false;
  const age = context.now - persisted.savedAt;
  if (age < 0 || age > (policy.freshness.maxPersistedAgeMs ?? 0)) return false;
  if (policy.owner === "installation") return true;
  return sameClientSessionScope(persisted.scope, context.currentScope);
}

/** Opened Mail conversation: bodies, recipients and attachment names. Memory only. */
export const MAIL_MESSAGE_RESOURCE = defineResourcePolicy({
  name: "mail.messages",
  sensitivity: "message-content",
  owner: "account",
  storage: "memory",
  freshness: { staleTimeMs: 0, gcTimeMs: 0 },
  schemaVersion: 1,
});

/** Body-free Mail thread summaries. Account-private; kept in memory under current scope. */
export const MAIL_THREAD_SUMMARY_RESOURCE = defineResourcePolicy({
  name: "mail.thread-summaries",
  sensitivity: "account",
  owner: "account",
  storage: "memory",
  freshness: { staleTimeMs: 30_000, gcTimeMs: 300_000 },
  schemaVersion: 1,
});

/** One Task detail; confirmed with the server whenever a view mounts. */
export const TASK_DETAIL_RESOURCE = defineResourcePolicy({
  name: "tasks.detail",
  sensitivity: "account",
  owner: "account",
  storage: "memory",
  freshness: { staleTimeMs: 0, gcTimeMs: 300_000 },
  schemaVersion: 1,
});
