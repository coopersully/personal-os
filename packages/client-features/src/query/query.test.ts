import { describe, expect, it, vi } from "vitest";
import { ClientScopeChangedError, type ClientSessionScope } from "../session/index.js";
import {
  acceptsPersistedResource,
  applyScopedCachePlan,
  createCacheBoundSession,
  defineResourcePolicy,
  discardScopedQueries,
  isQueryKeyInScope,
  isQueryKeyOutsideScope,
  MAIL_MESSAGE_RESOURCE,
  MAIL_THREAD_SUMMARY_RESOURCE,
  queryKeyScope,
  type ResourcePolicy,
  readInScope,
  resourceQueryMeta,
  type ScopedQueryCache,
  scopedQueryKey,
  scopedQueryOptions,
  shouldPersistQuery,
  TASK_DETAIL_RESOURCE,
} from "./index.js";

const a1 = { accountId: "user-1", origin: "https://api-a.example.test" };
const a2 = { accountId: "user-2", origin: "https://api-a.example.test" };
const b1 = { accountId: "user-1", origin: "https://api-b.example.test" };

/** A minimal in-memory stand-in for a QueryClient's key-level behavior. */
function fakeCache(entries: [readonly unknown[], unknown][]) {
  const data = new Map(entries.map(([key, value]) => [JSON.stringify(key), { key, value }]));
  const matches = (
    filters: {
      predicate?: (q: { queryKey: readonly unknown[] }) => boolean;
      queryKey?: readonly unknown[];
    },
    key: readonly unknown[],
  ) =>
    filters.predicate
      ? filters.predicate({ queryKey: key })
      : JSON.stringify(key) === JSON.stringify(filters.queryKey);
  const cache = {
    cancelQueries: vi.fn(async () => {}),
    removeQueries: vi.fn((filters: Parameters<ScopedQueryCache["removeQueries"]>[0]) => {
      for (const [id, entry] of data) if (matches(filters, entry.key)) data.delete(id);
    }),
    setQueryData: vi.fn((key: readonly unknown[], value: unknown) => {
      data.set(JSON.stringify(key), { key, value });
    }),
    invalidateQueries: vi.fn(async () => {}),
  } satisfies ScopedQueryCache;
  return { cache, keys: () => [...data.values()].map(({ key }) => key) };
}

describe("scoped keys", () => {
  it("place the account and server third so root prefixes still match", () => {
    expect(scopedQueryKey("mail", "messages", a1, "thread-1")).toEqual([
      "mail",
      "messages",
      a1,
      "thread-1",
    ]);
    expect(scopedQueryKey("mail", "messages", null)).toEqual(["mail", "messages", null]);
    const key = scopedQueryKey("tasks", "detail", { ...a1, extra: true } as ClientSessionScope);
    expect(key[2]).toEqual(a1);
    expect(queryKeyScope(["me"])).toBeNull();
    expect(isQueryKeyInScope(key, a1)).toBe(true);
    expect(isQueryKeyInScope(key, a2)).toBe(false);
    expect(isQueryKeyOutsideScope(key, b1)).toBe(true);
    expect(isQueryKeyOutsideScope(key, null)).toBe(true);
    expect(isQueryKeyOutsideScope(["me"], a1)).toBe(false);
  });
});

describe("scoped reads", () => {
  it("refuse a response that returns after its scope stopped being current", async () => {
    let current: ClientSessionScope | null = a1;
    let release: (value: string) => void = () => {};
    const pending = readInScope({
      currentScope: () => current,
      scope: a1,
      read: () => new Promise<string>((resolve) => (release = resolve)),
    });
    current = a2;
    release("account one's record");
    await expect(pending).rejects.toBeInstanceOf(ClientScopeChangedError);
    await expect(
      readInScope({ currentScope: () => null, scope: a1, read: async () => "never" }),
    ).rejects.toBeInstanceOf(ClientScopeChangedError);
    await expect(
      readInScope({
        currentScope: () => a1,
        scope: a1,
        read: async () => "ok",
        error: () => new Error("custom"),
      }),
    ).resolves.toBe("ok");
  });

  it("build options from the resource policy and pass the abort signal", async () => {
    const read = vi.fn(
      async ({ scope }: { scope: ClientSessionScope; signal: AbortSignal | undefined }) =>
        scope.accountId,
    );
    const options = scopedQueryOptions({
      root: "mail",
      kind: "messages",
      parts: ["thread-1"],
      scope: a1,
      currentScope: () => a1,
      policy: MAIL_MESSAGE_RESOURCE,
      read,
    });
    expect(options).toMatchObject({
      queryKey: ["mail", "messages", a1, "thread-1"],
      enabled: true,
      staleTime: 0,
      gcTime: 0,
      meta: { resource: MAIL_MESSAGE_RESOURCE },
    });
    const controller = new AbortController();
    await expect(options.queryFn({ signal: controller.signal })).resolves.toBe("user-1");
    expect(read).toHaveBeenCalledWith({ scope: a1, signal: controller.signal });
    await expect(options.queryFn()).resolves.toBe("user-1");

    const waiting = scopedQueryOptions({
      root: "mail",
      kind: "messages",
      parts: [null],
      scope: a1,
      currentScope: () => a1,
      policy: MAIL_MESSAGE_RESOURCE,
      read,
    });
    expect(waiting.enabled).toBe(false);
    await expect(waiting.queryFn()).rejects.toBeInstanceOf(ClientScopeChangedError);
    const signedOut = scopedQueryOptions({
      root: "mail",
      kind: "summaries",
      scope: null,
      currentScope: () => null,
      policy: MAIL_THREAD_SUMMARY_RESOURCE,
      read,
    });
    expect(signedOut.queryKey).toEqual(["mail", "summaries", null]);
    expect(signedOut.enabled).toBe(false);
  });

  it("refuse installation resources, which are not account scoped", () => {
    const installation = defineResourcePolicy({
      name: "desktop.updates",
      sensitivity: "public",
      owner: "installation",
      storage: "memory",
      freshness: { staleTimeMs: 0, gcTimeMs: 0 },
      schemaVersion: 1,
    });
    expect(resourceQueryMeta(installation)).toEqual({
      resource: installation,
      sessionIndependent: true,
    });
    expect(() =>
      scopedQueryOptions({
        root: "desktop",
        kind: "updates",
        scope: a1,
        currentScope: () => a1,
        policy: installation,
        read: async () => null,
      }),
    ).toThrow("not account-owned");
  });
});

describe("scope discard and cache plans", () => {
  it("cancels and drops only the ended scope's entries", async () => {
    const { cache, keys } = fakeCache([
      [scopedQueryKey("tasks", "detail", a1, "t"), 1],
      [scopedQueryKey("mail", "messages", a1, "m"), 2],
      [scopedQueryKey("tasks", "detail", a2, "t"), 3],
      [scopedQueryKey("tasks", "detail", b1, "t"), 4],
      [["me"], 5],
    ]);
    await discardScopedQueries(cache, a1);
    expect(cache.cancelQueries).toHaveBeenCalledTimes(1);
    expect(keys()).toEqual([
      scopedQueryKey("tasks", "detail", a2, "t"),
      scopedQueryKey("tasks", "detail", b1, "t"),
      ["me"],
    ]);
  });

  it("binds a session controller so every ended scope is discarded", async () => {
    const { cache, keys } = fakeCache([
      [scopedQueryKey("tasks", "detail", a1, "t"), 1],
      [scopedQueryKey("tasks", "detail", b1, "t"), 2],
    ]);
    const session = createCacheBoundSession(cache);
    session.confirm(a1);
    session.changeOrigin(b1.origin);
    await vi.waitFor(() => expect(keys()).toEqual([scopedQueryKey("tasks", "detail", b1, "t")]));

    const onDiscardError = vi.fn();
    const failing = {
      ...cache,
      cancelQueries: vi.fn(async () => Promise.reject(new Error("boom"))),
    };
    const other = createCacheBoundSession(failing, { onDiscardError });
    other.confirm(b1);
    other.reject();
    await vi.waitFor(() => expect(onDiscardError).toHaveBeenCalledWith(new Error("boom")));
    const silent = createCacheBoundSession(failing);
    silent.confirm(b1);
    expect(silent.signOut()).toBe(true);
  });

  it("applies a mutation's plan only while its scope is current", async () => {
    const { cache, keys } = fakeCache([[scopedQueryKey("tasks", "detail", a1, "gone"), 1]]);
    let current: ClientSessionScope | null = a1;
    const guard = { scope: a1, currentScope: () => current };
    const plan = {
      set: { queryKey: scopedQueryKey("tasks", "detail", a1, "t"), data: "done" },
      remove: [scopedQueryKey("tasks", "detail", a1, "gone")],
      invalidate: [["tasks"]],
    };
    await expect(applyScopedCachePlan(cache, plan, guard)).resolves.toBe(true);
    expect(keys()).toEqual([scopedQueryKey("tasks", "detail", a1, "t")]);
    expect(cache.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tasks"] });

    current = null;
    cache.setQueryData.mockClear();
    await expect(applyScopedCachePlan(cache, plan, guard)).resolves.toBe(false);
    expect(cache.setQueryData).not.toHaveBeenCalled();

    current = a1;
    await expect(
      applyScopedCachePlan(
        cache,
        { set: null, remove: [scopedQueryKey("tasks", "detail", a2, "t")], invalidate: [] },
        guard,
      ),
    ).rejects.toThrow("another account");
  });
});

describe("resource policies", () => {
  const base: ResourcePolicy = {
    name: "test",
    sensitivity: "account",
    owner: "account",
    storage: "memory",
    freshness: { staleTimeMs: 0, gcTimeMs: 0 },
    schemaVersion: 1,
  };

  it("keep Mail message content in memory and discard it when unobserved", () => {
    expect(MAIL_MESSAGE_RESOURCE).toMatchObject({
      sensitivity: "message-content",
      storage: "memory",
      freshness: { gcTimeMs: 0 },
    });
    expect(Object.isFrozen(MAIL_MESSAGE_RESOURCE)).toBe(true);
    const mail = { ...base, sensitivity: "message-content" as const };
    expect(() => defineResourcePolicy({ ...mail, storage: "device-cache" })).toThrow("memory-only");
    expect(() =>
      defineResourcePolicy({ ...mail, freshness: { staleTimeMs: 0, gcTimeMs: 1 } }),
    ).toThrow("discarded when unobserved");
    expect(() => defineResourcePolicy({ ...mail, owner: "installation" })).toThrow(
      "belongs to an account",
    );
  });

  it("reject incomplete or unsafe declarations", () => {
    expect(() => defineResourcePolicy({ ...base, name: "" })).toThrow("needs a name");
    expect(() => defineResourcePolicy({ ...base, schemaVersion: 0 })).toThrow("schemaVersion");
    expect(() => defineResourcePolicy({ ...base, schemaVersion: 1.5 })).toThrow("schemaVersion");
    expect(() =>
      defineResourcePolicy({ ...base, freshness: { staleTimeMs: -1, gcTimeMs: 0 } }),
    ).toThrow("non-negative");
    expect(() =>
      defineResourcePolicy({ ...base, freshness: { staleTimeMs: 0, gcTimeMs: Number.NaN } }),
    ).toThrow("non-negative");
    expect(() =>
      defineResourcePolicy({ ...base, sensitivity: "financial", storage: "device-cache" }),
    ).toThrow("encrypted store");
    expect(() => defineResourcePolicy({ ...base, owner: "installation" })).toThrow(
      "installation-owned",
    );
    expect(() => defineResourcePolicy({ ...base, storage: "device-cache" })).toThrow(
      "maxPersistedAgeMs",
    );
  });

  it("persist only declared device-cache resources for the same schema and scope", () => {
    const cached = defineResourcePolicy({
      ...base,
      storage: "device-cache",
      freshness: { staleTimeMs: 0, gcTimeMs: 0, maxPersistedAgeMs: 1_000 },
    });
    const installation = defineResourcePolicy({
      ...cached,
      sensitivity: "public",
      owner: "installation",
    });
    expect(shouldPersistQuery({ meta: resourceQueryMeta(cached) })).toBe(true);
    expect(shouldPersistQuery({ meta: resourceQueryMeta(TASK_DETAIL_RESOURCE) })).toBe(false);
    expect(shouldPersistQuery({ meta: resourceQueryMeta(MAIL_MESSAGE_RESOURCE) })).toBe(false);
    expect(
      shouldPersistQuery({
        meta: { resource: { ...MAIL_MESSAGE_RESOURCE, storage: "device-cache" } },
      }),
    ).toBe(false);
    expect(
      shouldPersistQuery({
        meta: { resource: { ...base, sensitivity: "financial", storage: "device-cache" } },
      }),
    ).toBe(false);
    expect(shouldPersistQuery({})).toBe(false);
    expect(shouldPersistQuery({ meta: { resource: null } })).toBe(false);

    const persisted = { schemaVersion: 1, savedAt: 1_000, scope: a1 };
    const context = { now: 1_500, currentScope: a1 };
    expect(acceptsPersistedResource(cached, persisted, context)).toBe(true);
    expect(acceptsPersistedResource(cached, { ...persisted, schemaVersion: 2 }, context)).toBe(
      false,
    );
    expect(acceptsPersistedResource(cached, persisted, { ...context, now: 2_001 })).toBe(false);
    expect(acceptsPersistedResource(cached, persisted, { ...context, now: 999 })).toBe(false);
    expect(acceptsPersistedResource(cached, persisted, { ...context, currentScope: b1 })).toBe(
      false,
    );
    expect(
      acceptsPersistedResource(
        installation,
        { ...persisted, scope: null },
        { now: 1_500, currentScope: null },
      ),
    ).toBe(true);
    expect(acceptsPersistedResource(TASK_DETAIL_RESOURCE, persisted, context)).toBe(false);
  });
});
