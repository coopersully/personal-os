import {
  type ClientSessionController,
  createClientSessionController,
} from "../session/controller.js";
import {
  ClientScopeChangedError,
  type ClientSessionScope,
  isClientSessionScope,
  sameClientSessionScope,
} from "../session/scope.js";
import { type ResourcePolicy, resourceQueryMeta } from "./policy.js";

/*
 * Account- and server-scoped query options shared by every renderer (NOH-75),
 * generalized from the NOH-174 task pilot.
 *
 * Renderer-neutral: returns plain options and talks to the cache through the minimal
 * structural {@link ScopedQueryCache}, which a TanStack QueryClient of any 5.x version
 * satisfies. Key shape is `[root, kind, { accountId, origin } | null, ...parts]`, so
 * existing `[root]` prefix invalidation still reaches scoped reads.
 */

export type ScopedQueryKey = readonly [string, string, ClientSessionScope | null, ...unknown[]];

export function scopedQueryKey(
  root: string,
  kind: string,
  scope: ClientSessionScope | null,
  ...parts: readonly unknown[]
): ScopedQueryKey {
  return [
    root,
    kind,
    scope ? { accountId: scope.accountId, origin: scope.origin } : null,
    ...parts,
  ];
}

/** The scope stored in a shared key, or null for unscoped and installation keys. */
export function queryKeyScope(queryKey: readonly unknown[]): ClientSessionScope | null {
  const candidate = queryKey[2];
  return isClientSessionScope(candidate) ? candidate : null;
}

/** True for a shared scoped key that belongs to `scope`; use it as a cache predicate. */
export function isQueryKeyInScope(queryKey: readonly unknown[], scope: ClientSessionScope) {
  return sameClientSessionScope(queryKeyScope(queryKey), scope);
}

/** True for a scoped key whose account or server is not `scope` (or no session is current). */
export function isQueryKeyOutsideScope(
  queryKey: readonly unknown[],
  scope: ClientSessionScope | null,
) {
  const keyScope = queryKeyScope(queryKey);
  return !!keyScope && !sameClientSessionScope(keyScope, scope);
}

/**
 * Runs `read` for `scope`, refusing to resolve once `currentScope()` names another
 * account or server: checked before the request and again when its response arrives.
 */
export async function readInScope<T>(options: {
  currentScope: () => ClientSessionScope | null;
  scope: ClientSessionScope;
  read: () => Promise<T>;
  error?: () => Error;
}): Promise<T> {
  const changed = options.error ?? (() => new ClientScopeChangedError());
  if (!sameClientSessionScope(options.currentScope(), options.scope)) throw changed();
  const value = await options.read();
  if (!sameClientSessionScope(options.currentScope(), options.scope)) throw changed();
  return value;
}

/**
 * Plain options for an account-owned read. Until the scope and every key part are
 * known the key holds nulls and `enabled` is false, so callers may always call their
 * renderer's `useQuery` and AND their own conditions in. `read` receives the query's
 * abort signal so logout cancellation reaches the transport.
 */
export function scopedQueryOptions<T>(options: {
  root: string;
  kind: string;
  parts?: readonly unknown[];
  scope: ClientSessionScope | null;
  currentScope: () => ClientSessionScope | null;
  policy: ResourcePolicy;
  read: (context: { scope: ClientSessionScope; signal: AbortSignal | undefined }) => Promise<T>;
}) {
  const { currentScope, policy, scope } = options;
  if (policy.owner !== "account") {
    throw new Error(`Resource "${policy.name}" is not account-owned; use an unscoped key.`);
  }
  const parts = options.parts ?? [];
  const ready = !!scope && parts.every((part) => part !== null && part !== undefined);
  return {
    queryKey: scopedQueryKey(options.root, options.kind, scope, ...parts),
    queryFn: async (context: { signal?: AbortSignal } = {}): Promise<T> => {
      if (!scope || !ready) throw new ClientScopeChangedError();
      return readInScope({
        currentScope,
        scope,
        read: () => options.read({ scope, signal: context.signal }),
      });
    },
    enabled: ready,
    staleTime: policy.freshness.staleTimeMs,
    gcTime: policy.freshness.gcTimeMs,
    meta: resourceQueryMeta(policy),
  };
}

type KeyPredicate = (query: { queryKey: readonly unknown[] }) => boolean;

/** The subset of a TanStack QueryClient the shared session contracts need. */
export interface ScopedQueryCache {
  cancelQueries(filters: { predicate: KeyPredicate }): Promise<unknown>;
  removeQueries(filters: {
    predicate?: KeyPredicate;
    queryKey?: readonly unknown[];
    exact?: boolean;
  }): void;
  setQueryData(queryKey: readonly unknown[], data: unknown): unknown;
  invalidateQueries(filters: { queryKey: readonly unknown[] }): Promise<unknown>;
}

/** Cancels in-flight reads of `scope`, then drops every cached entry it owns. */
export async function discardScopedQueries(cache: ScopedQueryCache, scope: ClientSessionScope) {
  const predicate: KeyPredicate = ({ queryKey }) => isQueryKeyInScope(queryKey, scope);
  // Start cancellation, then remove at once so nothing renders the old account while it
  // settles; remove again afterwards, even if cancelling failed, because a cancelled
  // query reverts to its previous state.
  const cancelled = cache.cancelQueries({ predicate });
  cache.removeQueries({ predicate });
  try {
    await cancelled;
  } finally {
    cache.removeQueries({ predicate });
  }
}

export type ScopedCachePlan<T = unknown> = {
  /** Authoritative record to write at its scoped key. */
  set: { queryKey: readonly unknown[]; data: T } | null;
  /** Exact entries to drop because the record is gone. */
  remove: readonly (readonly unknown[])[];
  /** Prefixes to invalidate. */
  invalidate: readonly (readonly unknown[])[];
};

/**
 * Applies a mutation's cache plan, but only while `scope` is still current: a write
 * acknowledged after logout, account replacement or a server change is discarded
 * rather than written into whichever session is current now. Returns whether applied.
 */
export async function applyScopedCachePlan(
  cache: ScopedQueryCache,
  plan: ScopedCachePlan,
  guard: { scope: ClientSessionScope; currentScope: () => ClientSessionScope | null },
): Promise<boolean> {
  if (!sameClientSessionScope(guard.currentScope(), guard.scope)) return false;
  const scopedOutside = [plan.set?.queryKey, ...plan.remove].some(
    (key) => key && isQueryKeyOutsideScope(key, guard.scope),
  );
  if (scopedOutside) throw new Error("A cache plan named another account's entries.");
  if (plan.set) cache.setQueryData(plan.set.queryKey, plan.set.data);
  for (const queryKey of plan.remove) cache.removeQueries({ queryKey, exact: true });
  await Promise.all(plan.invalidate.map((queryKey) => cache.invalidateQueries({ queryKey })));
  return true;
}

/**
 * Creates a session controller whose ended scopes are cancelled and discarded from
 * `cache`. Apps report sign-in, rejection, sign-out and server changes to it.
 */
export function createCacheBoundSession(
  cache: ScopedQueryCache,
  options: { onDiscardError?: (error: unknown) => void } = {},
): ClientSessionController {
  return createClientSessionController({
    onScopeEnded: ({ scope }) => {
      discardScopedQueries(cache, scope).catch((error: unknown) => options.onDiscardError?.(error));
    },
  });
}
