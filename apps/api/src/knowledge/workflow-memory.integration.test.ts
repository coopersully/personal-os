import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  knowledgeUsageEvents,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  type KnowledgeContextPack,
  type KnowledgeMutationInput,
  type KnowledgeRecord,
  knowledgeContextPackSchema,
  knowledgeDreamPageSchema,
  knowledgeMemoryUnavailableHint,
  knowledgeReceiptSchema,
  knowledgeWorkflowMemoryMaxBytes,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { vi } from "vitest";
import { createApp } from "../app.js";
import { loadConfig } from "../config.js";
import { AppError, errorResponse } from "../errors.js";
import type { FinanceMaintenanceService } from "../finance-maintenance-service.js";
import type { createFinanceService } from "../finance-service.js";
import type { FinanceStatusService } from "../finance-status-service.js";
import { registerFinanceRoutes } from "../routes/finances.js";
import { registerMailStewardshipRoutes } from "../routes/mail-stewardship.js";
import { hashToken } from "../security.js";
import type { AppEnv, Principal } from "../types.js";
import {
  createKnowledgeAccess,
  createKnowledgeDisclosureCache,
  ownedUsageRevisions,
  projectKnowledgeRevision,
} from "./access.js";
import { createKnowledgeContextService } from "./context-service.js";
import { createKnowledgeLifecycleService } from "./lifecycle-service.js";
import { createKnowledgeRecordService } from "./record-service.js";
import { createKnowledgeWorkflowMemory } from "./workflow-memory.js";

let container: StartedPostgreSqlContainer;
let database: DatabaseClient;
const now = () => new Date("2026-11-15T12:00:00Z");
const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const config = () => ({ db: database.db, now, encryptionKey });

function app() {
  return createApp({
    db: database.db,
    now,
    config: loadConfig({
      APP_BASE_URL: "https://app.example.com",
      API_BASE_URL: "https://api.example.com",
      APP_ENCRYPTION_KEY: encryptionKey,
      MCP_INTERNAL_SECRET: "knowledge-test-internal-secret-32-chars",
      DATABASE_URL: container.getConnectionUri(),
      GOOGLE_REDIRECT_URI: "https://api.example.com/v1/connectors/google/callback",
      X_REDIRECT_URI: "https://api.example.com/v1/x-bookmarks/callback",
    }),
  });
}

function fact(
  value: string,
  overrides: Partial<KnowledgeMutationInput> = {},
  subject = `Subject ${randomUUID()}`,
) {
  return {
    mutationKey: randomUUID(),
    content: {
      kind: "fact",
      value: { subject, predicate: "detail", value: { type: "string", value } },
    },
    scope: { workspace: null },
    tags: ["fixture"],
    evidence: [
      { type: "statement", wording: "I said this myself.", sessionRef: "chat", messageRef: "m" },
    ],
    ...overrides,
  } satisfies KnowledgeMutationInput;
}

async function setUp() {
  const userId = randomUUID();
  const sessionId = randomUUID();
  await database.db.insert(users).values({
    id: userId,
    email: `${userId}@example.test`,
    displayName: "Owner",
    passwordHash: "unused",
    planningTimezone: "UTC",
  });
  await database.db.insert(sessions).values({
    id: sessionId,
    userId,
    tokenHash: hashToken(randomUUID()),
    expiresAt: new Date(now().getTime() + 60 * 60_000),
  });
  const owner: Principal = {
    userId,
    actorId: userId,
    actorType: "user",
    sessionId,
    scopes: new Set(),
  };
  const records = createKnowledgeRecordService(config());
  const lifecycle = createKnowledgeLifecycleService(config());
  return {
    owner,
    context: createKnowledgeContextService(config()),
    async agent(
      scopes: AccessScope[],
      authorizationConnectionId = randomUUID(),
    ): Promise<Principal & { token: string }> {
      const actorId = randomUUID();
      const token = randomUUID();
      await database.db.insert(accessTokens).values({
        id: actorId,
        authorizationConnectionId,
        userId,
        name: "Maintenance host",
        tokenHash: hashToken(token),
        scopes,
      });
      return { userId, actorId, actorType: "agent", scopes: new Set(scopes), token };
    },
    async save(input: KnowledgeMutationInput) {
      return knowledgeReceiptSchema.parse(await records.create(owner, input)).record;
    },
    /** A record the person blocked from agents, and one in Trash. */
    async hidden(workspace: "finances" | "mail") {
      const blocked = await this.save(fact("Blocked", { scope: { workspace } }));
      await lifecycle.mutate(owner, {
        action: "set_access",
        agentAccess: "blocked",
        recordId: blocked.id,
        expectedRevision: blocked.revision,
        mutationKey: randomUUID(),
      });
      const trashed = await this.save(fact("Trashed", { scope: { workspace } }));
      await lifecycle.mutate(owner, {
        action: "trash",
        recordId: trashed.id,
        expectedRevision: trashed.revision,
        mutationKey: randomUUID(),
      });
      return [blocked.id, trashed.id];
    },
  };
}

/** An unscoped record derived from `source`: it inherits the source's workspace. */
function citing(source: Pick<KnowledgeRecord, "id" | "revision">, value: string) {
  return fact(value, {
    purposes: ["planning"],
    evidence: [
      { type: "domain_record", domain: "knowledge", id: source.id, revision: source.revision },
    ],
  });
}

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
const ids = (pack: KnowledgeContextPack) =>
  [...pack.stated, ...pack.inferred, ...pack.tentative, ...pack.conflicts].map(({ id }) => id);

/** Finance and Mail routes with stubbed maintenance, so memory is the only live dependency. */
function maintenanceRoutes(
  principal: Principal,
  workflowMemory: ReturnType<typeof createKnowledgeWorkflowMemory>,
) {
  const hono = new Hono<AppEnv>();
  hono.use("*", async (context, next) => {
    context.set("principal", principal);
    context.set("requestId", "workflow-memory-test");
    await next();
  });
  hono.onError(errorResponse);
  const data = {
    run: null,
    challengeId: null,
    nextAction: null,
    recovery: null,
    conversationBatch: null,
    monthlyWork: null,
  };
  const canonicalFinanceMaintenance = {
    maintainFinances: vi.fn(async () => ({ schemaVersion: 1, data })),
  };
  const mailMaintenance = {
    maintain: vi.fn(async () => ({
      run: { id: randomUUID(), domain: "mail", status: "completed" },
      summary: "Mail is maintained.",
      verification: null,
    })),
  };
  const mutationContext = (context: Context<AppEnv>) => ({
    principal: context.get("principal"),
    requestId: context.get("requestId"),
  });
  registerFinanceRoutes({
    app: hono,
    canonicalFinanceMaintenance: canonicalFinanceMaintenance as never,
    financeMaintenance: {} as FinanceMaintenanceService,
    financeStatus: {} as FinanceStatusService,
    finances: {} as ReturnType<typeof createFinanceService>,
    mutationContext,
    workflowMemory,
  });
  registerMailStewardshipRoutes({
    app: hono,
    maintenance: mailMaintenance as never,
    mutationContext,
    stewardship: {} as never,
    workflowMemory,
  });
  return {
    post(path: string, body: unknown) {
      return hono.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    },
  };
}

describe("workspace workflow memory", () => {
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("dreams over authorized ordinary memory, prioritizes ended validity and invalidates stale continuations", async () => {
    const f = await setUp();
    const ordinary = await f.save(fact("Occasional detail"));
    const due = await f.save(
      fact("Review this first", { validity: { validFrom: null, validUntil: now().toISOString() } }),
    );
    const sensitive = await f.save(fact("Private", { sensitivity: "sensitive" }));
    await f.save(citing(sensitive, "Derived private observation"));
    await f.save(fact("Other workspace", { scope: { workspace: "finances" } }));
    await f.hidden("mail");
    const host = await f.agent(["knowledge:read", "mail:read"]);
    const api = app();
    const fetchPage = (cursor?: string) =>
      api.request("https://api.example.com/v1/knowledge/dream", {
        method: "POST",
        headers: { authorization: `Bearer ${host.token}`, "content-type": "application/json" },
        body: JSON.stringify({ limit: 1, cursor }),
      });
    const first = await fetchPage();
    expect(first.status).toBe(200);
    const page = knowledgeDreamPageSchema.parse(await first.json());
    expect(page.items).toMatchObject([{ id: due.id, reason: "validity_ended", ownerHeld: true }]);
    if (!page.nextCursor) throw new Error("Expected a second page");
    const next = knowledgeDreamPageSchema.parse(await (await fetchPage(page.nextCursor)).json());
    expect(next.items).toMatchObject([{ id: ordinary.id, reason: "routine_review" }]);
    expect(next.nextCursor).toBeNull();
    await f.save(fact("New memory"));
    expect((await fetchPage(page.nextCursor)).status).toBe(409);
  });

  it("surfaces conflicting agent memories and clears the conflict after verified supersession", async () => {
    const f = await setUp();
    const host = await f.agent(["knowledge:read", "knowledge:write"]);
    const records = createKnowledgeRecordService(config());
    const lifecycle = createKnowledgeLifecycleService(config());
    const first = knowledgeReceiptSchema.parse(
      await records.create(host, fact("Tuesday", {}, "Meeting day")),
    ).record;
    const second = knowledgeReceiptSchema.parse(
      await records.create(host, fact("Wednesday", {}, "Meeting day")),
    ).record;
    await f.save(fact("Keep for session startup", { core: true }));
    const page = await f.context.dream(host, {});
    expect(page.items.map((item) => item.reason)).toEqual(["conflict", "conflict", "session_core"]);
    expect(
      page.items
        .slice(0, 2)
        .map((item) => item.id)
        .sort(),
    ).toEqual([first.id, second.id].sort());
    const receipt = await lifecycle.mutate(host, {
      action: "supersede",
      recordId: first.id,
      expectedRevision: first.revision,
      replacementId: second.id,
      mutationKey: randomUUID(),
    });
    expect(receipt).toMatchObject({ record: { status: "superseded", supersededBy: second.id } });
    const updated = await f.context.dream(host, {});
    expect(updated.items.map((item) => item.reason)).not.toContain("conflict");
    expect(updated.items.map((item) => item.id)).not.toContain(first.id);
  });

  it("separates surfaced, applied and corrected revisions and ranks each review group by recent use", async () => {
    const f = await setUp();
    const host = await f.agent(["knowledge:read", "knowledge:write"]);
    const readOnly = await f.agent(["knowledge:read"]);
    const a = await f.save(fact("Morning"));
    const b = await f.save(fact("Afternoon"));
    const [untouched, used] = a.id.localeCompare(b.id) < 0 ? ([a, b] as const) : ([b, a] as const);
    const ref = { recordId: used.id, revision: used.revision };
    const report = { outcomeId: randomUUID(), purpose: "planning" as const, usedMemories: [ref] };
    const api = app();
    const call = (path: string, body: unknown, token = host.token) =>
      api.request(`https://api.example.com/v1/knowledge/${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await call("search", {})).status).toBe(200);
    expect((await call("usage", report, readOnly.token)).status).toBe(403);
    const retries = await Promise.all([call("usage", report), call("usage", report)]);
    expect(retries.map((r) => r.status)).toEqual([200, 200]);
    expect((await call("usage", { ...report, purpose: "review" })).status).toBe(409);
    const review = async () =>
      knowledgeDreamPageSchema.parse(await (await call("dream", {})).json()).items;
    expect(await review()).toMatchObject([
      {
        id: used.id,
        revision: 1,
        usage: { surfaced30d: 1, applied30d: 1, appliedLifetime: 1, purposes30d: ["planning"] },
      },
      { id: untouched.id, usage: { surfaced30d: 1, applied30d: 0 } },
    ]);
    await createKnowledgeLifecycleService(config()).mutate(f.owner, {
      action: "revise",
      recordId: used.id,
      expectedRevision: 1,
      mutationKey: randomUUID(),
      content: fact("New wording").content,
    });
    expect((await call("usage", { ...report, outcomeId: randomUUID() })).status).toBe(200);
    expect((await review())[0]).toMatchObject({
      id: used.id,
      revision: 2,
      usage: { applied30d: 2, staleApplied30d: 1, corrected30d: 1, surfaced30d: 1 },
    });
    await database.db
      .update(knowledgeUsageEvents)
      .set({ occurredAt: new Date(now().getTime() - 31 * 86400000) })
      .where(eq(knowledgeUsageEvents.recordId, used.id));
    const older = (await review()).find((item) => item.id === used.id);
    expect(older?.usage).toMatchObject({
      appliedLifetime: 2,
      applied30d: 0,
      corrected30d: 0,
      staleApplied30d: 0,
      purposes30d: [],
    });
    const foreign = await (await setUp()).agent(["knowledge:read", "knowledge:write"]);
    expect((await call("usage", report, foreign.token)).status).toBe(404);
  });

  it("deduplicates a rotated connection without losing actor evidence or trusting stale grants", async () => {
    const f = await setUp();
    const connection = randomUUID();
    const scopes: AccessScope[] = ["knowledge:read", "knowledge:write"];
    const original = await f.agent(scopes, connection);
    const next = await f.agent(scopes, connection);
    const unrelated = await f.agent(scopes);
    const a = await f.save(fact("First"));
    const b = await f.save(fact("Second"));
    const usedMemories = [a, b].map(({ id, revision }) => ({ recordId: id, revision }));
    const report = { outcomeId: randomUUID(), purpose: "planning" as const, usedMemories };
    await f.context.recordUse(original, report);
    await database.db
      .update(accessTokens)
      .set({ revokedAt: now() })
      .where(eq(accessTokens.id, original.actorId));
    await expect(f.context.recordUse(original, report)).rejects.toMatchObject({
      code: "forbidden",
    });
    await f.context.recordUse(next, { ...report, usedMemories: [...usedMemories].reverse() });
    await expect(f.context.recordUse(next, { ...report, purpose: "review" })).rejects.toMatchObject(
      { code: "conflict" },
    );
    await expect(
      f.context.recordUse(next, { ...report, usedMemories: usedMemories.slice(1) }),
    ).rejects.toMatchObject({ code: "conflict" });
    const events = await database.db.query.knowledgeUsageEvents.findMany({
      where: eq(knowledgeUsageEvents.userId, f.owner.userId),
    });
    expect(events.map((row) => row.actorId)).toEqual([original.actorId, original.actorId]);
    await f.context.recordUse(unrelated, report);
    expect(
      (await f.context.dream(next, {})).items.map((item) => item.usage.appliedLifetime),
    ).toEqual([2, 2]);
    await database.db
      .update(accessTokens)
      .set({ scopes: ["knowledge:read"] })
      .where(eq(accessTokens.id, next.actorId));
    await expect(f.context.recordUse(next, report)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("keeps disclosure specific to each revision in a shared Dream pass", async () => {
    const f = await setUp();
    const host = await f.agent(["knowledge:read"]);
    const saved = await f.save(fact("Preference"));
    const lifecycle = createKnowledgeLifecycleService(config());
    for (const [revision, sensitivity] of [
      [1, "sensitive"],
      [2, "standard"],
    ] as const) {
      await lifecycle.mutate(f.owner, {
        action: "set_sensitivity",
        sensitivity,
        recordId: saved.id,
        expectedRevision: revision,
        mutationKey: randomUUID(),
      });
    }
    await database.db.transaction(async (tx) => {
      const access = createKnowledgeAccess(now);
      await access.admit(tx, host, ["knowledge:read"], "read");
      const checked = createKnowledgeDisclosureCache();
      const rows = await ownedUsageRevisions(
        tx,
        host.userId,
        [1, 2].map((revision) => ({ id: saved.id, revision })),
      );
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        const result = await access.retrievalDisclosure(
          tx,
          host,
          projectKnowledgeRevision(row),
          checked,
        );
        expect(result).toMatchObject({
          state: "available",
          projection: { effectiveSensitivity: row.revision === 1 ? "standard" : "sensitive" },
        });
      }
    });
  });

  it("limits workflow usage signals to readers with the workspace grant", async () => {
    const f = await setUp();
    await f.save(fact("Shared"));
    const host = await f.agent(["knowledge:read", "mail:read"]);
    const limited = await f.agent(["knowledge:read"]);
    await f.context.workflowSection(host, { workspace: "mail", purpose: "communication" });
    await f.context.context(host, { workspace: "mail", purpose: "communication" });
    expect((await f.context.dream(limited, {})).items).toMatchObject([
      { usage: { surfaced30d: 0 } },
    ]);
    expect((await f.context.dream(host, {})).items).toMatchObject([{ usage: { surfaced30d: 2 } }]);
  });

  it("finance_start_includes_workspace_memory", async () => {
    const f = await setUp();
    // Saved for another purpose: purpose only ranks, so it still appears, after the match.
    const general = await f.save(fact("Unscoped preference", { purposes: ["planning"] }));
    const finance = await f.save(
      fact("Rent is split with Sarah", {
        scope: { workspace: "finances" },
        purposes: ["bookkeeping"],
      }),
    );
    const mail = await f.save(fact("Newsletters are skimmed", { scope: { workspace: "mail" } }));
    // Unscoped, but derived from Mail memory: effectively Mail's, so not Finance's.
    const fromMail = await f.save(citing(mail, "Newsletter senders bill monthly"));
    // Unscoped and derived from Finance memory only: it belongs here.
    const fromFinance = await f.save(citing(finance, "Sarah pays by transfer"));
    const hidden = await f.hidden("finances");
    const host = await f.agent([
      "finances:maintain",
      "finances:read",
      "mail:read",
      "knowledge:read",
    ]);
    const routes = maintenanceRoutes(
      host,
      createKnowledgeWorkflowMemory({ context: f.context, log: vi.fn() }),
    );

    const started = await routes.post("/v1/finances/maintenance", { operation: "start" });
    expect(started.status).toBe(200);
    const body = (await started.json()) as { data: { memory: KnowledgeContextPack | null } };
    const memory = knowledgeContextPackSchema.parse(body.data.memory);
    // Purpose ranks the bookkeeping record first; unscoped memory is included; Mail's, directly
    // or through a source, is not, even though this host may read Mail.
    expect(ids(memory)[0]).toBe(finance.id);
    expect(ids(memory).toSorted()).toEqual([finance.id, general.id, fromFinance.id].toSorted());
    for (const id of [mail.id, fromMail.id, ...hidden]) expect(ids(memory)).not.toContain(id);
    expect(memory.truncated).toBe(false);
    expect(bytes(body.data.memory)).toBeLessThanOrEqual(knowledgeWorkflowMemoryMaxBytes);

    // Resume and continue responses are unchanged.
    const resumed = await routes.post("/v1/finances/maintenance", {
      operation: "resume",
      runId: randomUUID(),
    });
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).not.toHaveProperty("data.memory");
  });

  it("mail_start_includes_workspace_memory", async () => {
    const f = await setUp();
    const general = await f.save(fact("Unscoped preference", { purposes: ["planning"] }));
    const mail = await f.save(
      fact("Reply to the landlord within a day", {
        scope: { workspace: "mail" },
        purposes: ["communication"],
      }),
    );
    const finance = await f.save(fact("Rent is split", { scope: { workspace: "finances" } }));
    const fromFinance = await f.save(citing(finance, "Rent is due on the first"));
    const fromMail = await f.save(citing(mail, "The landlord prefers email"));
    const hidden = await f.hidden("mail");
    const host = await f.agent(["mail:read", "mail:write", "finances:read", "knowledge:read"]);
    const routes = maintenanceRoutes(
      host,
      createKnowledgeWorkflowMemory({ context: f.context, log: vi.fn() }),
    );

    const response = await routes.post("/v1/mail/maintenance", {});
    expect(response.status).toBe(200);
    const body = (await response.json()) as { memory: KnowledgeContextPack | null };
    const memory = knowledgeContextPackSchema.parse(body.memory);
    expect(ids(memory)[0]).toBe(mail.id);
    expect(ids(memory).toSorted()).toEqual([mail.id, general.id, fromMail.id].toSorted());
    for (const id of [finance.id, fromFinance.id, ...hidden]) expect(ids(memory)).not.toContain(id);
    expect(bytes(body.memory)).toBeLessThanOrEqual(knowledgeWorkflowMemoryMaxBytes);
  });

  it("composes workflow memory into both maintenance routes of the app", async () => {
    const f = await setUp();
    const mail = await f.save(fact("Archive receipts", { scope: { workspace: "mail" } }));
    const host = await f.agent(["mail:read", "mail:write", "knowledge:read"]);
    const response = await app().request("https://api.example.com/v1/mail/maintenance", {
      method: "POST",
      headers: { authorization: `Bearer ${host.token}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { memory: KnowledgeContextPack | null };
    expect(ids(knowledgeContextPackSchema.parse(body.memory))).toEqual([mail.id]);

    const finance = await f.save(fact("Rent is split", { scope: { workspace: "finances" } }));
    const financeHost = await f.agent(["finances:maintain", "finances:read", "knowledge:read"]);
    const started = await app().request("https://api.example.com/v1/finances/maintenance", {
      method: "POST",
      headers: { authorization: `Bearer ${financeHost.token}`, "content-type": "application/json" },
      body: JSON.stringify({ operation: "start" }),
    });
    expect(started.status).toBe(200);
    const result = (await started.json()) as { data: { memory: KnowledgeContextPack | null } };
    expect(ids(knowledgeContextPackSchema.parse(result.data.memory))).toEqual([finance.id]);
  });

  it("workflow_memory_excludes_sensitive", async () => {
    const f = await setUp();
    const included = await f.save(fact("Included", { scope: { workspace: "finances" } }));
    const sensitive = await f.save(
      fact("Salary", { scope: { workspace: "finances" }, sensitivity: "sensitive" }),
    );
    // Standard on its own, but it cites a sensitive record, so it reads as sensitive.
    const derived = await f.save(
      fact("Derived", {
        evidence: [
          {
            type: "domain_record",
            domain: "knowledge",
            id: sensitive.id,
            revision: sensitive.revision,
          },
        ],
      }),
    );
    const host = await f.agent(["finances:maintain", "finances:read", "knowledge:read"]);
    const memory = await f.context.workflowSection(host, {
      workspace: "finances",
      purpose: "bookkeeping",
    });
    expect(memory && ids(memory)).toEqual([included.id]);
    // Sensitive memory stays readable by search and the context pack; it only never loads here.
    const pack = await f.context.context(host, { workspace: "finances", purpose: "bookkeeping" });
    expect(ids(pack)).toEqual(expect.arrayContaining([included.id, sensitive.id, derived.id]));
  });

  it("workflow_memory_null_without_scope", async () => {
    const f = await setUp();
    await f.save(fact("Rent is split", { scope: { workspace: "finances" } }));
    const host = await f.agent(["finances:maintain", "finances:read"]);
    const log = vi.fn();
    const routes = maintenanceRoutes(
      host,
      createKnowledgeWorkflowMemory({ context: f.context, log }),
    );
    const started = await routes.post("/v1/finances/maintenance", { operation: "start" });
    expect(started.status).toBe(200);
    expect(await started.json()).toHaveProperty("data.memory", null);
    expect(
      await f.context.workflowSection(host, { workspace: "finances", purpose: "bookkeeping" }),
    ).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("workflow_memory_fits_16_kib_without_cutting_records", async () => {
    const f = await setUp();
    const value = "é".repeat(1_800);
    for (let i = 0; i < 12; i++)
      await f.save(fact(`${i} ${value}`, { scope: { workspace: "finances" } }));
    const host = await f.agent(["finances:maintain", "finances:read", "knowledge:read"]);
    const memory = await f.context.workflowSection(host, {
      workspace: "finances",
      purpose: "bookkeeping",
    });
    if (!memory) throw new Error("Expected a memory section.");
    expect(bytes(memory)).toBeLessThanOrEqual(knowledgeWorkflowMemoryMaxBytes);
    expect(memory.truncated).toBe(true);
    expect(ids(memory).length).toBeGreaterThan(0);
    expect(ids(memory).length).toBeLessThan(12);
    for (const record of memory.stated)
      expect(record.content).toMatchObject({
        value: { value: { value: expect.stringMatching(/é{1800}$/u) } },
      });
    // The section is not a page; search fetches the rest.
    expect(memory.nextCursor).toBeNull();
  });

  it("a_memory_failure_still_starts_maintenance_with_unavailable_memory", async () => {
    const f = await setUp();
    // A unique value in a real record's content, echoed by the failures below the way a parse
    // error can echo the value it rejected. It must never reach the log.
    const secret = `fixture-${randomUUID()}`;
    const record = await f.save(fact(secret, { scope: { workspace: "finances" } }));
    expect(JSON.stringify(record.content)).toContain(secret);
    const host = await f.agent([
      "finances:maintain",
      "finances:read",
      "mail:read",
      "mail:write",
      "knowledge:read",
    ]);
    const log = vi.fn();
    const failing = {
      workflowSection: vi
        .fn()
        .mockRejectedValueOnce(new AppError("conflict", `Memory changed: ${secret}`))
        // A multi-line message, like a formatted Zod error, keeps every line out of the stack.
        .mockRejectedValueOnce(
          new Error(`Invalid memory:\n${JSON.stringify(record.content, null, 2)}`),
        )
        // Anything thrown is still reported, without a stack.
        .mockRejectedValueOnce(secret),
    };
    const routes = maintenanceRoutes(
      host,
      createKnowledgeWorkflowMemory({ context: failing, log }),
    );

    const started = await routes.post("/v1/finances/maintenance", { operation: "start" });
    expect(started.status).toBe(200);
    // A failure is marked, so the agent never reads it as having no memory access (M4).
    const unavailable = { state: "unavailable", hint: knowledgeMemoryUnavailableHint };
    expect(await started.json()).toHaveProperty("data.memory", unavailable);
    for (let i = 0; i < 2; i++) {
      const mail = await routes.post("/v1/mail/maintenance", {});
      expect(mail.status).toBe(200);
      expect(await mail.json()).toHaveProperty("memory", unavailable);
    }

    expect(failing.workflowSection).toHaveBeenCalledWith(host, {
      workspace: "finances",
      purpose: "bookkeeping",
    });
    expect(failing.workflowSection).toHaveBeenCalledWith(host, {
      workspace: "mail",
      purpose: "communication",
    });
    expect(log).toHaveBeenCalledTimes(3);
    const [appError, parseError, thrown] = log.mock.calls.map(([entry]) => entry);
    expect(appError).toEqual({
      event: "knowledge_workflow_memory_failed",
      workspace: "finances",
      errorName: "AppError",
      errorCode: "conflict",
      errorStack: expect.stringMatching(/^\s+at /u),
      durationMs: expect.any(Number),
      method: "POST",
      path: "/v1/finances/maintenance",
      requestId: "workflow-memory-test",
      status: 200,
    });
    expect(parseError).toMatchObject({
      workspace: "mail",
      errorName: "Error",
      errorStack: expect.stringMatching(/^\s+at /u),
      path: "/v1/mail/maintenance",
    });
    expect(parseError).not.toHaveProperty("errorCode");
    expect(thrown).toMatchObject({ workspace: "mail", errorName: "NonError" });
    expect(thrown).not.toHaveProperty("errorStack");
    for (const entry of [appError, parseError, thrown]) {
      expect(entry).not.toHaveProperty("errorMessage");
      expect(JSON.stringify(entry)).not.toContain(secret);
      expect(JSON.stringify(entry)).not.toContain("Invalid memory");
    }
  });
});
