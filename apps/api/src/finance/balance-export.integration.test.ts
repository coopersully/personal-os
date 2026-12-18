import { createHash, randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  type EncryptedCredentials,
  financeAccounts,
  financeBalanceSnapshots,
  financeProviderItems,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";
import { recordDisclosure as actualRecordDisclosure } from "../scoped-read.js";
import type { Principal } from "../types.js";
import { createFinanceAccountService } from "./account-service.js";
import { createBalanceExport } from "./balance-export.js";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceForecastScoringService } from "./forecast-scoring-service.js";

const now = () => new Date("2026-12-07T16:00:00Z");
describe.sequential("Finance balance evidence", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-balance-export" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    await database.db.execute(sql`CREATE TABLE fixture_parts (
      storage_key text, part_index integer, payload jsonb NOT NULL, PRIMARY KEY (storage_key, part_index))`);
  }, 240_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  }, 30_000);

  async function fixture() {
    const db = database.db;
    const userId = randomUUID();
    const accountId = randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: "Balance owner",
      email: `${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "America/New_York",
    });
    const itemId = randomUUID();
    const providerItemId = randomUUID();
    await db.insert(financeProviderItems).values({
      id: itemId,
      userId,
      provider: "plaid",
      providerItemId,
      syncState: "current",
      lastSyncedAt: now(),
      encryptedCredentials: { ciphertext: "fixture", iv: "fixture", tag: "fixture", version: 1 },
    });
    await db.insert(financeAccounts).values({
      userId,
      id: accountId,
      provider: "plaid",
      providerItemRecordId: itemId,
      providerItemId,
      providerAccountId: randomUUID(),
      status: "connected",
      institution: "Synthetic Bank",
      name: "Checking",
      kind: "cash",
      currencyCode: "USD",
    });
    const principal: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const original = {
      id: randomUUID(),
      userId,
      accountId,
      observedOn: "2025-11-01",
      observedAt: new Date("2025-11-01T15:00:00Z"),
      createdAt: new Date("2025-11-01T15:00:01Z"),
      balanceCents: -12345,
      currencyCode: "USD",
    };
    await db.insert(financeBalanceSnapshots).values(original);
    return { db, principal, original, accountId };
  }

  it("preserves the bank observation 401 days later after forecast maintenance and disconnection", async () => {
    const { db, principal, original, accountId } = await fixture();
    const scoring = createFinanceForecastScoringService({
      db,
      finances: createFinanceService({ db, now }),
    });
    await scoring.recordAndScoreFinanceForecasts(principal.userId, now());
    const read = () =>
      db.select().from(financeBalanceSnapshots).where(eq(financeBalanceSnapshots.id, original.id));
    expect(await read()).toEqual([original]);
    const context = await loadFinanceAuthorization({ db, principal, requestId: randomUUID() });
    await createFinanceAccountService({ db, now }).disconnect(accountId, "disconnect", context);
    expect(await read()).toEqual([original]);
  });

  function exporter(principal: Principal, accountIds: string[]) {
    type Dependencies = Parameters<typeof createBalanceExport>[0];
    const grant: Awaited<ReturnType<Dependencies["authorize"]>> = {
      entitlements: { userId: principal.userId, revision: 1, workspaces: ["finances"] },
      scopeRevision: "1",
      credentialExpiresAt: null,
      consentExpiresAt: null,
      grantExpiresAt: null,
      observations: { kind: "all" },
      cutoff: now(),
      accountIds,
    };
    const recordDisclosure = vi.fn<Dependencies["recordDisclosure"]>(actualRecordDisclosure);
    const deps: Dependencies = {
      db: database.db,
      now,
      encryptionKey: randomBytes(32).toString("base64"),
      authorize: async () => grant,
      recordDisclosure,
      store: {
        async put(tx, key, index, part) {
          await tx.execute(
            sql`INSERT INTO fixture_parts VALUES (${key},${index},${JSON.stringify(part)}::jsonb)`,
          );
        },
        async get(tx, key, index) {
          const { rows } = await tx.execute<{ payload: EncryptedCredentials | "invalidated" }>(
            sql`SELECT payload FROM fixture_parts WHERE storage_key=${key} AND part_index=${index}`,
          );
          return rows[0]?.payload ?? null;
        },
        async invalidate(tx, key) {
          await tx.execute(
            sql`DELETE FROM fixture_parts WHERE storage_key=${key} AND part_index>=0`,
          );
          await tx.execute(
            sql`INSERT INTO fixture_parts VALUES (${key},-1,'"invalidated"'::jsonb)
              ON CONFLICT (storage_key,part_index) DO UPDATE SET payload=excluded.payload`,
          );
        },
      },
    };
    return { grant, recordDisclosure, deps, ...createBalanceExport(deps) };
  }

  it("resumes a lossless fixed snapshot across 5,000 rows, an edit and a backfill", async () => {
    const { db, principal, accountId, original } = await fixture();
    const other = await fixture();
    const excluded = randomUUID();
    await db.insert(financeAccounts).values({
      id: excluded,
      userId: principal.userId,
      institution: "Excluded",
      name: "Excluded",
      provider: "manual",
      status: "manual",
    });
    await db.insert(financeBalanceSnapshots).values([
      { ...original, id: randomUUID(), accountId: excluded },
      {
        ...original,
        id: randomUUID(),
        createdAt: new Date(now().getTime() + 1),
        observedAt: now(),
      },
    ]);
    await db.execute(sql`INSERT INTO finance_balance_snapshots
      (id, user_id, account_id, observed_at, observed_on, created_at, balance_cents, currency_code)
      SELECT ('00000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid,
        ${principal.userId}, ${accountId}, '2026-01-01T00:00:00.123456Z'::timestamptz + i * interval '1 second',
        '2026-01-01', '2026-01-02', CASE WHEN i = 1 THEN NULL ELSE 9007199254740992 + i END, 'USD'
      FROM generate_series(1,4999) i`);
    const api = exporter(principal, [accountId, other.accountId]);
    const manifest = await api.create(principal, randomUUID());
    expect(manifest.parts.map((part) => part.count)).toEqual(Array(20).fill(250));
    const first = await api.retrieve(principal, manifest.id, 0);
    expect(first.records[0]).toMatchObject({
      balanceCents: null,
      observedAt: "2026-01-01T00:00:01.123456Z",
    });
    expect(first.records[1]?.balanceCents).toBe("9007199254740994");
    await db
      .update(financeBalanceSnapshots)
      .set({ balanceCents: 777 })
      .where(eq(financeBalanceSnapshots.id, original.id));
    await db.insert(financeBalanceSnapshots).values({
      ...original,
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      observedAt: new Date("2026-02-02"),
    });
    api.grant.cutoff = new Date(now().getTime() + 1_000);
    const resumed = createBalanceExport(api.deps);
    expect(await resumed.create(principal, manifest.id)).toEqual(manifest);
    const ids = new Set<string>();
    let page = first;
    for (const [index, descriptor] of manifest.parts.entries()) {
      if (index > 0) page = await resumed.retrieve(principal, manifest.id, index);
      expect(page.cutoff).toBe(manifest.cutoff);
      expect(page.next).toBe(index === 19 ? null : index + 1);
      expect(createHash("sha256").update(JSON.stringify(page.records)).digest("hex")).toBe(
        descriptor.sha256,
      );
      for (const row of page.records) ids.add(row.id);
    }
    expect(ids.size).toBe(5000);
    expect(page.records.at(-1)).toMatchObject({ id: original.id, balanceCents: "-12345" });
    expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).toMatchObject({
      operation: "finance.balance.export.retrieve",
      outcome: "allowed",
      cutoff: now(),
      recordIds: page.records.map((row) => row.id),
      resultDigest: manifest.parts.at(-1)?.sha256,
    });
    const intent = api.recordDisclosure.mock.calls[0]?.[2].intentId;
    if (!intent) throw new Error("Missing export intent");
    expect(intent).not.toBe(manifest.id);
    const receipts = await db.select().from(auditEvents).where(eq(auditEvents.requestId, intent));
    const retrievals = receipts.filter((row) => row.action === "finance.balance.export.retrieve");
    expect(retrievals).toHaveLength(20);
    expect(retrievals.map((row) => row.after?.resultDigest).sort()).toEqual(
      manifest.parts.map((part) => part.sha256).sort(),
    );
    expect(receipts.filter((row) => row.action === "finance.balance.export.create")).toHaveLength(
      20,
    );
    expect(receipts.filter((row) => row.action === "finance.balance.export.resume")).toHaveLength(
      1,
    );
    expect(
      retrievals.every(
        (row) => row.after?.outcome === "allowed" && row.after.cutoff === manifest.cutoff,
      ),
    ).toBe(true);
    expect(await resumed.retrieve(principal, manifest.id, 19)).toEqual(page);
    api.grant.cutoff = now();
    const fresh = await api.create(principal, randomUUID());
    expect(fresh.parts.at(-1)?.count).toBe(1);
    expect((await api.retrieve(principal, fresh.id, 19)).records.at(-1)).toMatchObject({
      id: original.id,
      balanceCents: "777",
    });
    expect((await api.retrieve(principal, fresh.id, 20)).next).toBeNull();
    api.grant.entitlements = { userId: principal.userId, revision: 2, workspaces: ["tasks"] };
    await expect(resumed.retrieve(principal, manifest.id, 1)).rejects.toMatchObject({
      code: "forbidden",
    });
    api.grant.entitlements = { userId: principal.userId, revision: 1, workspaces: ["finances"] };
    await expect(resumed.retrieve(principal, manifest.id, 0)).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("keeps a disconnected observation exportable and denies stale grants without disclosing IDs", async () => {
    const { db, principal, accountId, original } = await fixture();
    const context = await loadFinanceAuthorization({ db, principal, requestId: randomUUID() });
    await createFinanceAccountService({ db, now }).disconnect(accountId, "disconnect", context);
    const api = exporter(principal, [accountId]);
    const { id } = await api.create(principal, randomUUID());
    const denied = { code: "forbidden" };
    await expect(api.retrieve(principal, id, 90)).rejects.toMatchObject(denied);
    await expect(
      api.retrieve({ ...principal, actorId: randomUUID(), actorType: "agent" }, id, 0),
    ).rejects.toMatchObject(denied);
    const other = await fixture();
    api.grant.entitlements = {
      userId: other.principal.userId,
      revision: 1,
      workspaces: ["finances"],
    };
    await expect(api.retrieve(other.principal, id, 0)).rejects.toMatchObject(denied);
    expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).not.toHaveProperty("intentId");
    const deniedRows = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, other.principal.userId));
    const foreign = deniedRows.filter((row) => row.entityType === "disclosure");
    expect(foreign).toHaveLength(1);
    expect(foreign[0]?.after?.outcome).toBe("denied");
    expect(foreign[0]?.after).not.toHaveProperty("recordIds");
    expect(JSON.stringify(foreign)).not.toContain(id);
    expect(JSON.stringify(foreign)).not.toContain(original.id);
    api.grant.entitlements = { userId: principal.userId, revision: 1, workspaces: ["finances"] };
    expect((await api.retrieve(principal, id, 0)).records).toMatchObject([
      { id: original.id, balanceCents: "-12345" },
    ]);
    api.grant.accountIds = [];
    await expect(api.retrieve(principal, id, 0)).rejects.toMatchObject(denied);
    expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).toMatchObject({
      outcome: "denied",
      fields: [],
      recordIds: [],
    });
    const empty = await api.create(principal, randomUUID());
    expect((await api.retrieve(principal, empty.id, 0)).records).toEqual([]);
    api.grant.accountIds = [accountId];
    await expect(api.retrieve(principal, id, 0)).rejects.toMatchObject(denied);
    for (const entitlements of [null, { userId: principal.userId, revision: 2, workspaces: [] }]) {
      api.grant.entitlements = entitlements;
      await expect(api.create(principal, randomUUID())).rejects.toMatchObject(denied);
    }
  });

  it("keeps two agents' intents separate when they retry the same external UUID", async () => {
    const { db, principal, accountId } = await fixture();
    const one: Principal = { ...principal, actorType: "agent", actorId: randomUUID() };
    const two: Principal = { ...one, actorId: randomUUID() };
    const api = exporter(one, [accountId]);
    const id = randomUUID();
    const manifest = await api.create(one, id);
    await api.create(two, id);
    expect(await api.create(one, id)).toEqual(manifest);
    await api.retrieve(two, id, 0);
    await api.retrieve(one, id, 0);
    const rows = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, principal.userId));
    const receipts = rows.filter((row) => row.entityType === "disclosure");
    expect(receipts).toHaveLength(5);
    const first = receipts.filter((row) => row.actorId === one.actorId);
    const second = receipts.filter((row) => row.actorId === two.actorId);
    expect(first).toHaveLength(3);
    expect(second).toHaveLength(2);
    expect(new Set(first.map((row) => row.requestId)).size).toBe(1);
    expect(new Set(second.map((row) => row.requestId)).size).toBe(1);
    expect(first[0]?.requestId).not.toBe(second[0]?.requestId);
    expect(receipts.every((row) => row.requestId !== id)).toBe(true);
  });

  it("does not link an untrusted manifest from a different actor with the same retry ID", async () => {
    const { db, principal, accountId } = await fixture();
    const api = exporter(principal, [accountId]);
    const put = vi.spyOn(api.deps.store, "put");
    const id = randomUUID();
    await api.create(principal, id);
    const sealed = put.mock.calls.find((call) => call[2] === -1)?.[3];
    if (!sealed) throw new Error("Expected encrypted manifest");
    const agent: Principal = { ...principal, actorType: "agent", actorId: randomUUID() };
    vi.spyOn(api.deps.store, "get").mockResolvedValueOnce(sealed);
    await expect(api.create(agent, id)).rejects.toMatchObject({ code: "forbidden" });
    expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).not.toHaveProperty("intentId");
    const failed = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.actorId, agent.actorId));
    expect(failed).toHaveLength(1);
    expect(failed[0]?.requestId).not.toBe(api.recordDisclosure.mock.calls[0]?.[2].intentId);
    expect(failed[0]?.after).toEqual({
      outcome: "failed",
      cutoff: now().toISOString(),
      scopeRevision: "1",
    });
    expect(JSON.stringify(failed)).not.toContain(id);
    expect((await api.retrieve(principal, id, 0)).records).toHaveLength(1);
  });

  it("invalidates and denies a part that expires while storage is reading", async () => {
    const { db, principal, accountId } = await fixture();
    const api = exporter(principal, [accountId]);
    const manifest = await api.create(principal, randomUUID());
    let at = now();
    const get = api.deps.store.get;
    const late = createBalanceExport({
      ...api.deps,
      now: () => at,
      store: {
        ...api.deps.store,
        async get(...args) {
          const result = await get(...args);
          if (args[2] === 0) at = new Date(manifest.expiresAt);
          return result;
        },
      },
    });
    await expect(late.retrieve(principal, manifest.id, 0)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(api.retrieve(principal, manifest.id, 0)).rejects.toMatchObject({
      code: "forbidden",
    });
    const rows = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, principal.userId));
    const attempts = rows.filter((row) => row.action === "finance.balance.export.retrieve");
    expect(attempts).toHaveLength(2);
    expect(
      attempts.every((row) => row.after?.outcome === "denied" && !("recordIds" in row.after)),
    ).toBe(true);
    expect(JSON.stringify(attempts)).not.toContain(manifest.id);
  });

  it.each([
    ["part write", "credentialExpiresAt"],
    ["manifest write", "grantExpiresAt"],
    ["resume read", "consentExpiresAt"],
    ["resume receipt", "credentialExpiresAt"],
    ["part read", "grantExpiresAt"],
    ["part receipt", "consentExpiresAt"],
  ] as const)("withholds export data when %s reaches %s", async (phase, field) => {
    const { db, principal, accountId, original } = await fixture();
    const api = exporter(principal, [accountId]);
    const id = randomUUID();
    const creating = phase.endsWith("write");
    if (!creating) await api.create(principal, id);
    let at = new Date(now().getTime() + 5000);
    api.grant.cutoff = at;
    const deadline = new Date(at.getTime() + 1000);
    // Existing snapshots expire much later. Only the live grant times out here.
    api.grant[field] = deadline;
    let storageKey = "";
    const late = createBalanceExport({
      ...api.deps,
      now: () => at,
      store: {
        ...api.deps.store,
        async get(...args) {
          const result = await api.deps.store.get(...args);
          storageKey = args[1];
          if (
            (phase === "resume read" && args[2] === -1) ||
            (phase === "part read" && args[2] === 0)
          )
            at = deadline;
          return result;
        },
        async put(...args) {
          await api.deps.store.put(...args);
          if (
            (phase === "part write" && args[2] === 0) ||
            (phase === "manifest write" && args[2] === -1)
          )
            at = deadline;
        },
      },
      async recordDisclosure(...args) {
        await api.deps.recordDisclosure(...args);
        if (phase.endsWith("receipt") && args[2].outcome === "allowed") at = deadline;
      },
    });
    const result =
      creating || phase.startsWith("resume")
        ? late.create(principal, id)
        : late.retrieve(principal, id, 0);
    await expect(result).rejects.toMatchObject({ code: "forbidden" });
    expect(at).toBe(deadline);
    const receipts = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, principal.userId));
    expect(receipts.filter((row) => row.after?.outcome === "allowed")).toHaveLength(
      creating ? 0 : 1,
    );
    const denials = receipts.filter((row) => row.after?.outcome === "denied");
    expect(denials).toHaveLength(1);
    expect(denials[0]?.after).not.toHaveProperty("recordIds");
    const firstIntent = api.recordDisclosure.mock.calls[0]?.[2].intentId;
    expect(firstIntent).toBeTruthy();
    if (phase === "resume read") {
      // A supplied retry ID and an opaque store hit do not prove ownership.
      expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).not.toHaveProperty("intentId");
      expect(denials[0]?.requestId).not.toBe(firstIntent);
    } else {
      expect(denials[0]?.requestId).toBe(firstIntent);
    }
    // Expiry during manifest lookup occurs before ownership can be verified.
    const expectedCutoff = creating || phase === "resume read" ? api.grant.cutoff : now();
    expect(denials[0]?.after).toEqual({
      outcome: "denied",
      scopeRevision: "expired",
      cutoff: expectedCutoff.toISOString(),
    });
    expect(JSON.stringify(denials)).not.toContain(original.id);
    expect(JSON.stringify(denials)).not.toContain(id);
    const { rows } = await db.execute(
      sql`SELECT part_index,payload FROM fixture_parts WHERE storage_key=${storageKey}`,
    );
    expect(rows).toEqual([{ part_index: -1, payload: "invalidated" }]);
    api.grant[field] = null;
    await expect(late.create(principal, id)).rejects.toMatchObject({ code: "forbidden" });
    expect((await late.create(principal, randomUUID())).parts[0]?.count).toBe(1);
  });

  it.each(["create", "resume", "retrieve"] as const)(
    "links the denied release to the committed %s without allowing replay",
    async (operation) => {
      const { db, principal, accountId, original } = await fixture();
      const api = exporter(principal, [accountId]);
      const id = randomUUID();
      const manifest = operation === "create" ? null : await api.create(principal, id);
      api.grant.cutoff = new Date(now().getTime() + 500);
      const expiresAt = new Date(now().getTime() + 1000);
      api.grant.grantExpiresAt = expiresAt;
      let at = api.grant.cutoff;
      const late = createBalanceExport({ ...api.deps, now: () => at });
      const transaction = db.transaction.bind(db);
      const spy = vi.spyOn(db, "transaction").mockImplementationOnce(async (run, config) => {
        const result = await transaction(run, config);
        at = expiresAt;
        return result;
      });
      try {
        const release =
          operation === "retrieve" ? late.retrieve(principal, id, 0) : late.create(principal, id);
        await expect(release).rejects.toMatchObject({ code: "forbidden" });
      } finally {
        spy.mockRestore();
      }
      const receipts = await db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.userId, principal.userId));
      const attempts = receipts.filter(
        (row) => row.action === `finance.balance.export.${operation}`,
      );
      expect(attempts.map((row) => row.after?.outcome).sort()).toEqual(["allowed", "denied"]);
      expect(new Set(attempts.map((row) => row.id)).size).toBe(2);
      const intent = api.recordDisclosure.mock.calls[0]?.[2].intentId;
      expect(intent).toBeTruthy();
      expect(intent).not.toBe(id);
      expect(receipts.every((row) => row.requestId === intent)).toBe(true);
      const denied = attempts.find((row) => row.after?.outcome === "denied");
      expect(denied?.after).toEqual({
        outcome: "denied",
        scopeRevision: "expired",
        cutoff: manifest?.cutoff ?? api.grant.cutoff.toISOString(),
      });
      expect(JSON.stringify(denied)).not.toContain(id);
      expect(JSON.stringify(denied)).not.toContain(original.id);
      api.grant.grantExpiresAt = null;
      await expect(late.retrieve(principal, id, 0)).rejects.toMatchObject({ code: "forbidden" });
      await expect(late.create(principal, id)).rejects.toMatchObject({ code: "forbidden" });
      expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).not.toHaveProperty("intentId");
    },
  );

  it("caps the manifest and staged parts at the earliest live deadline and rejects malformed authority", async () => {
    const { principal, accountId } = await fixture();
    const api = exporter(principal, [accountId]);
    api.grant.credentialExpiresAt = new Date(now().getTime() + 15000);
    api.grant.grantExpiresAt = new Date(now().getTime() + 10000);
    api.grant.consentExpiresAt = new Date(now().getTime() + 5000);
    const put = vi.spyOn(api.deps.store, "put");
    const manifest = await api.create(principal, randomUUID());
    expect(manifest.expiresAt).toBe(api.grant.consentExpiresAt.toISOString());
    expect(put.mock.calls.map((call) => call[4])).toEqual([
      api.grant.consentExpiresAt,
      api.grant.consentExpiresAt,
    ]);
    api.grant.consentExpiresAt = new Date(NaN);
    await expect(api.create(principal, randomUUID())).rejects.toMatchObject({ code: "forbidden" });
    api.grant.consentExpiresAt = now();
    await expect(api.create(principal, randomUUID())).rejects.toMatchObject({ code: "forbidden" });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("refuses an altered part, stale cutoff and expired snapshot", async () => {
    const { principal, accountId } = await fixture();
    const api = exporter(principal, [accountId]);
    const first = await api.create(principal, randomUUID());
    const get = api.deps.store.get;
    api.deps.store.get = async (...args) => {
      const part = await get(...args);
      if (!part || part === "invalidated" || args[2] !== 0) return part;
      return { ...part, tag: "tampered" };
    };
    const intent = api.recordDisclosure.mock.calls[0]?.[2].intentId;
    if (!intent) throw new Error("Missing export intent");
    await expect(api.retrieve(principal, first.id, 0)).rejects.toThrow();
    expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).toMatchObject({
      outcome: "failed",
      intentId: intent,
      cutoff: new Date(first.cutoff),
      fields: [],
      recordIds: [],
    });
    const attempts = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, intent));
    const failures = attempts.filter((row) => row.after?.outcome === "failed");
    expect(failures).toHaveLength(1);
    expect(failures[0]?.after).toEqual({
      outcome: "failed",
      cutoff: first.cutoff,
      scopeRevision: api.grant.scopeRevision,
    });
    api.deps.store.get = get;
    await expect(api.retrieve(principal, first.id, 0)).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.create(principal, first.id)).rejects.toMatchObject({ code: "forbidden" });
    const stale = await api.create(principal, randomUUID());
    api.grant.cutoff = new Date(now().getTime() - 1);
    await expect(api.retrieve(principal, stale.id, 0)).rejects.toMatchObject({ code: "forbidden" });
    const second = await api.create(principal, randomUUID());
    const later = createBalanceExport({ ...api.deps, now: () => new Date(second.expiresAt) });
    await expect(later.retrieve(principal, second.id, 0)).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("constrains observation time independently of ingestion and invalidates a narrower retry", async () => {
    const { db, principal, accountId, original } = await fixture();
    const api = exporter(principal, [accountId]);
    const start = original.observedAt,
      endExclusive = new Date(start.getTime() + 5_000);
    api.grant.observations = { kind: "range", start, endExclusive };
    const old = {
      ...original,
      id: randomUUID(),
      createdAt: now(),
      observedAt: new Date(start.getTime() - 1),
    };
    const late = {
      ...original,
      id: randomUUID(),
      createdAt: now(),
      observedAt: new Date(start.getTime() + 1),
    };
    await db
      .insert(financeBalanceSnapshots)
      .values([old, late, { ...old, id: randomUUID(), observedAt: endExclusive }]);
    const manifest = await api.create(principal, randomUUID());
    const page = await api.retrieve(principal, manifest.id, 0);
    expect(page.records.map((row) => row.id).sort()).toEqual([original.id, late.id].sort());
    api.grant.observations = { kind: "range", start: late.observedAt, endExclusive };
    await expect(api.create(principal, manifest.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.retrieve(principal, manifest.id, 0)).rejects.toMatchObject({
      code: "forbidden",
    });
    const fresh = await api.create(principal, randomUUID());
    expect((await api.retrieve(principal, fresh.id, 0)).records).toMatchObject([{ id: late.id }]);
  });

  it("stops after a receipt outage, an erasure or a workspace revocation", async () => {
    const { db, principal, accountId, original } = await fixture();
    const api = exporter(principal, [accountId]);
    const first = await api.create(principal, randomUUID());
    api.recordDisclosure.mockRejectedValueOnce(new Error("Recorder unavailable"));
    await expect(api.retrieve(principal, first.id, 0)).rejects.toThrow("Recorder unavailable");
    await db.delete(financeBalanceSnapshots).where(eq(financeBalanceSnapshots.id, original.id));
    api.grant.scopeRevision = "2";
    await expect(api.retrieve(principal, first.id, 0)).rejects.toMatchObject({ code: "forbidden" });
    const second = await api.create(principal, randomUUID());
    api.grant.entitlements = null;
    await expect(api.retrieve(principal, second.id, 0)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(api.recordDisclosure.mock.calls.at(-1)?.[2]).toMatchObject({
      outcome: "denied",
      recordIds: [],
    });
  });
});
