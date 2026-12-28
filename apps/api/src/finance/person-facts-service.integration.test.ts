import { resolve } from "node:path";
import {
  attentionItems,
  createDatabaseClient,
  financeAccounts,
  financeBalanceSnapshots,
  financeIncomeStreams,
  financePersonFacts,
  financeRecurringObligations,
  financeRecurringScheduleVersions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { type AccessScope, classifyFinancePositionGaps } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { registerFinancePersonFactRoutes } from "../routes/finance-person-facts.js";
import type { AppEnv, Principal } from "../types.js";
import { createFinancePersonFactQuestions } from "./person-fact-questions.js";
import { createFinancePersonFactsService } from "./person-facts-service.js";
import { createFinancePositionService } from "./position-service.js";

// Thursday, December 10, 2026 (UTC planning day); payday is Friday the 18th.
const at = new Date("2026-12-10T15:00:00Z");

function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing person fact fixture");
  return value;
}

describe.sequential("Finance person facts", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  const now = () => at;
  const services = () => {
    const questions = createFinancePersonFactQuestions({ db: database.db, now });
    return {
      questions,
      facts: createFinancePersonFactsService({ db: database.db, now, questions }),
      position: createFinancePositionService({ db: database.db, now }),
    };
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-person-facts" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function owner() {
    const user = required(
      (
        await database.db
          .insert(users)
          .values({
            displayName: "Facts owner",
            email: `facts-${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "UTC",
          })
          .returning()
      )[0],
    );
    const account = required(
      (
        await database.db
          .insert(financeAccounts)
          .values({
            userId: user.id,
            provider: "manual",
            status: "connected",
            name: "Checking",
            institution: "Credit union",
            kind: "cash",
            providerSubtype: "checking",
            balance: 300_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
          })
          .returning()
      )[0],
    );
    return { userId: user.id, accountId: account.id };
  }

  async function seed(userId: string, accountId: string) {
    await database.db.insert(financeIncomeStreams).values({
      userId,
      accountId,
      payer: "Employer",
      displayName: "Paycheck",
      cadence: "biweekly",
      expectedAmount: 250_000,
      amountTolerance: 0,
      nextExpectedDate: "2026-12-18",
      confidence: 9_500,
      source: "user",
      status: "active",
    });
    const obligation = (
      displayName: string,
      expectedAmount: number,
      nextExpectedDate: string,
      kind: "bill" | "subscription" | "savings" = "bill",
    ) => ({
      userId,
      sourceCurrencyCode: "USD",
      merchant: displayName,
      displayName,
      kind,
      cadence: "monthly" as const,
      expectedAmount,
      amountTolerance: 0,
      nextExpectedDate,
      confidence: 9_000,
      source: "user" as const,
      status: "active" as const,
    });
    await database.db
      .insert(financeRecurringObligations)
      .values([
        obligation("Rent", 150_000, "2026-12-15"),
        obligation("Phone", 6_000, "2026-12-12", "subscription"),
        obligation("Power", 9_000, "2026-12-22"),
      ]);
    // 40 days of balances: a $500 low on four days, $2,000 otherwise.
    await database.db.insert(financeBalanceSnapshots).values(
      Array.from({ length: 40 }, (_, day) => {
        const date = new Date(at.getTime() - day * 86_400_000);
        return {
          userId,
          accountId,
          observedAt: date,
          observedOn: date.toISOString().slice(0, 10),
          balanceCents: day % 10 === 3 ? 50_000 : 200_000,
          currencyCode: "USD",
        };
      }),
    );
  }

  async function openQuestions(userId: string) {
    return database.db
      .select()
      .from(attentionItems)
      .where(
        and(
          eq(attentionItems.userId, userId),
          eq(attentionItems.relatedEntityType, "finance_person_fact"),
          eq(attentionItems.status, "open"),
        ),
      );
  }

  const scope = { from: "2026-12-01", through: "2026-12-31" };

  it("infers both facts from recurring items and balance history, and the position uses them", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    const { facts, position } = services();

    const before = await position.readPosition(userId, scope);
    expect(before.committed).toMatchObject({
      quality: "unavailable",
      reasons: ["missing_commitments"],
    });
    await expect(position.readMissingPersonFacts(userId)).resolves.toEqual([
      "commitments",
      "protection_policy",
    ]);

    await expect(facts.inferMissing(userId)).resolves.toEqual({
      inferred: ["commitments", "protection_policy"],
      missing: [],
    });
    await expect(position.readMissingPersonFacts(userId)).resolves.toEqual([]);
    const read = await facts.read(userId);
    // Phone on the 12th and rent on the 15th are due before payday; power is after it.
    expect(read.facts[0]).toMatchObject({
      fact: "commitments",
      amountCents: 156_000,
      source: "inferred",
      recordedBy: "system",
      evidence: ["2026-12-12 Phone $60.00", "2026-12-15 Rent $1,500.00"],
    });
    expect(read.facts[0]?.basis).toContain("before the next payday on 2026-12-18");
    // One month of fixed outflows is $1,650; the 10th-percentile balance is $500.
    expect(read.facts[1]).toMatchObject({
      fact: "protection_policy",
      amountCents: 50_000,
    });
    expect(read.facts[1]?.basis).toContain("the lower of");

    const after = await position.readPosition(userId, scope);
    expect(after.committed).toMatchObject({
      cents: 156_000,
      quality: "qualified",
      reasons: ["inferred_person_fact"],
    });
    expect(after.protected).toMatchObject({ cents: 50_000, quality: "qualified" });
    expect(
      classifyFinancePositionGaps({ committed: after.committed, protected: after.protected }),
    ).toEqual({ confirmations: [], missingPersonFacts: [], unavailableEvidence: [] });
    expect(after.spendingCash).toMatchObject({ cents: 300_000, quality: "verified" });
    // No transaction coverage yet: spendable keeps that qualification alongside the estimate.
    expect(after.spendable).toMatchObject({
      cents: 300_000 - (after.pendingExposure.cents ?? 0) - 156_000 - 50_000,
      quality: "qualified",
    });
    expect(after.spendable.reasons).toContain("inferred_person_fact");
    expect(classifyFinancePositionGaps({ spendable: after.spendable, cash: after.cash })).toEqual({
      confirmations: [],
      missingPersonFacts: [],
      unavailableEvidence: [],
    });

    // A second inference with nothing new changes nothing (same revision, same position).
    const [rowBefore] = await database.db
      .select()
      .from(financePersonFacts)
      .where(eq(financePersonFacts.userId, userId))
      .orderBy(financePersonFacts.fact);
    await facts.inferMissing(userId);
    const [rowAfter] = await database.db
      .select()
      .from(financePersonFacts)
      .where(eq(financePersonFacts.userId, userId))
      .orderBy(financePersonFacts.fact);
    expect(rowAfter?.revision).toBe(rowBefore?.revision);
    expect((await position.readPosition(userId, scope)).revision).toBe(after.revision);

    // A new bill refreshes the inferred commitments in place.
    await database.db.insert(financeRecurringObligations).values({
      userId,
      sourceCurrencyCode: "USD",
      merchant: "Water",
      displayName: "Water",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 3_000,
      amountTolerance: 0,
      nextExpectedDate: "2026-12-16",
      confidence: 9_000,
      source: "user",
      status: "active",
    });
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]).toMatchObject({ amountCents: 159_000 });
  });

  it("sets aside both payments of a bill confirmed as twice a month", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    const { facts } = services();
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]).toMatchObject({ amountCents: 156_000 });
    const phone = required(
      (
        await database.db
          .select()
          .from(financeRecurringObligations)
          .where(
            and(
              eq(financeRecurringObligations.userId, userId),
              eq(financeRecurringObligations.displayName, "Phone"),
            ),
          )
      )[0],
    );
    const schedule = {
      userId,
      actorUserId: userId,
      obligationId: phone.id,
      sourceRevision: phone.revision,
      accountId: null,
      cadence: "semimonthly",
      semimonthlyDays: [12, 17],
      timezone: "UTC",
      anchorLocalDate: "2026-12-12",
      effectiveFrom: "2026-12-01",
      amountCents: 6_000,
      amountBasis: "fixed",
      currencyCode: "USD",
    };
    const confirmed = required(
      (await database.db.insert(financeRecurringScheduleVersions).values(schedule).returning())[0],
    );
    await facts.inferMissing(userId);
    // Before the 18th: rent, and the phone on both the 12th and the 17th.
    expect((await facts.read(userId)).facts[0]).toMatchObject({ amountCents: 162_000 });

    // The next date the bill had as a monthly one hides neither payment.
    await database.db
      .update(financeRecurringObligations)
      .set({ nextExpectedDate: "2026-12-22" })
      .where(eq(financeRecurringObligations.id, phone.id));
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]).toMatchObject({ amountCents: 162_000 });

    // An amount confirmed in another currency is never added up as dollars.
    await database.db
      .update(financeRecurringObligations)
      .set({ revision: phone.revision + 1 })
      .where(eq(financeRecurringObligations.id, phone.id));
    await database.db.insert(financeRecurringScheduleVersions).values({
      ...schedule,
      sourceRevision: phone.revision + 1,
      currencyCode: "EUR",
      supersedesId: confirmed.id,
    });
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]?.amountCents).toBeNull();
  });

  it("uses the known semimonthly calendar and USD account fallback without foreign or reserve paydays", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    await database.db
      .update(financeIncomeStreams)
      .set({ cadence: "semimonthly", payCalendarDays: [1, 20], nextExpectedDate: "2026-12-01" })
      .where(eq(financeIncomeStreams.userId, userId));
    const [reserve] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        provider: "manual",
        status: "connected",
        name: "Reserve savings",
        institution: "Credit union",
        kind: "cash",
        providerSubtype: "savings",
        balance: 100000,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10000,
      })
      .returning();
    if (!reserve) throw new Error("Missing reserve account");
    await database.db.insert(financeIncomeStreams).values([
      {
        userId,
        accountId,
        sourceCurrencyCode: "EUR",
        payer: "Foreign",
        displayName: "Foreign",
        cadence: "monthly",
        expectedAmount: 10000,
        amountTolerance: 0,
        nextExpectedDate: "2026-12-12",
        confidence: 9000,
        source: "user",
        status: "active",
      },
      {
        userId,
        accountId: reserve.id,
        payer: "Reserve",
        displayName: "Reserve",
        cadence: "monthly",
        expectedAmount: 10000,
        amountTolerance: 0,
        nextExpectedDate: "2026-12-12",
        confidence: 9000,
        source: "user",
        status: "active",
      },
    ]);
    await database.db.insert(financeRecurringObligations).values({
      userId,
      accountId,
      sourceCurrencyCode: null,
      merchant: "Bill",
      displayName: "Bill",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 5000,
      amountTolerance: 0,
      nextExpectedDate: "2026-12-18",
      confidence: 9000,
      source: "user",
      status: "active",
    });
    const { facts } = services();
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]).toMatchObject({ amountCents: 161000 });
    expect((await facts.read(userId)).facts[0]?.basis).toContain("2026-12-20");
  });

  it("takes the payday from pay in savings, never from bank interest", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    const [savings] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        provider: "manual",
        status: "connected",
        name: "Savings",
        institution: "Credit union",
        kind: "cash",
        providerSubtype: "savings",
        balance: 100_000,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10_000,
      })
      .returning();
    if (!savings) throw new Error("Missing savings account");
    await database.db
      .update(financeIncomeStreams)
      .set({ accountId: savings.id })
      .where(eq(financeIncomeStreams.userId, userId));
    await database.db.insert(financeIncomeStreams).values({
      userId,
      accountId,
      payer: "Credit union",
      displayName: "Interest Earned",
      cadence: "monthly",
      expectedAmount: 12,
      amountTolerance: 0,
      nextExpectedDate: "2026-12-13",
      confidence: 9_500,
      source: "inferred",
      status: "active",
    });
    const { facts } = services();
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]?.basis).toContain(
      "before the next payday on 2026-12-18",
    );
  });

  it("asks once per inferred fact, and the owner's answer stores person and resolves it", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    const { facts, questions } = services();
    await facts.inferMissing(userId);
    const first = await questions.raise(userId, []);
    const second = await questions.raise(userId, []);
    expect(first).toMatchObject({ created: 2, questionIds: [] });
    expect(second).toMatchObject({ created: 0, reused: 2 });
    expect(second.inferredQuestionIds).toEqual(first.inferredQuestionIds);
    expect(await openQuestions(userId)).toHaveLength(2);
    const listed = await facts.read(userId);
    expect(listed.facts.map((fact) => fact.questionId)).toEqual(first.inferredQuestionIds);

    const app = new Hono<AppEnv>();
    const principal: Principal = {
      actorId: userId,
      actorType: "user",
      scopes: new Set<AccessScope>(["finances:read", "finances:write"]),
      userId,
    };
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "person-facts-test");
      await next();
    });
    app.onError(errorResponse);
    registerFinancePersonFactRoutes({ app, service: facts });

    const answer = await app.request("/v1/finances/person-facts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        facts: [{ fact: "protection_policy", expectedRevision: 1, amountCents: 80_000 }],
      }),
    });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    const body = (await answer.json()) as Awaited<ReturnType<typeof facts.read>>;
    expect(body).toMatchObject({ inferred: ["commitments"], missing: [] });
    expect(body.facts[1]).toMatchObject({
      amountCents: 80_000,
      basis: "Set by you in nohmi.",
      questionId: null,
      recordedBy: "user",
      source: "person",
      state: "set",
    });
    const remaining = await openQuestions(userId);
    expect(remaining.map((item) => item.source?.remoteId)).toEqual([
      "finance_person_fact:commitments",
    ]);

    // Upkeep keeps refreshing only the inferred fact and never touches the answered one.
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[1]).toMatchObject({ amountCents: 80_000 });

    const get = await app.request("/v1/finances/person-facts");
    expect(get.status).toBe(200);
    await expect(get.json()).resolves.toMatchObject({ inferred: ["commitments"] });

    principal.scopes = new Set<AccessScope>(["finances:read"]);
    const denied = await app.request("/v1/finances/person-facts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        facts: [{ fact: "commitments", expectedRevision: null, amountCents: 1 }],
      }),
    });
    expect(denied.status).toBe(403);
  });

  it("leaves non-USD and unlabeled balances out of the protection floor", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    // A later, zero balance on ten days, in another currency or with none: not USD evidence.
    await database.db.insert(financeBalanceSnapshots).values(
      Array.from({ length: 10 }, (_, day) => {
        const date = new Date(at.getTime() - day * 86_400_000 + 3_600_000);
        return {
          userId,
          accountId,
          observedAt: date,
          observedOn: date.toISOString().slice(0, 10),
          balanceCents: 0,
          currencyCode: day % 2 ? "EUR" : null,
        };
      }),
    );
    const { facts } = services();
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[1]).toMatchObject({ amountCents: 50_000 });
  });

  it("rejects forged person attribution and preserves manual zero against fresh agents", async () => {
    const { userId } = await owner();
    const { facts, position } = services();
    const agent: Principal = { actorId: "agent", actorType: "agent", scopes: new Set(), userId };
    await expect(
      facts.set(agent, {
        facts: [
          {
            fact: "commitments",
            expectedRevision: null,
            amountCents: 10,
            statedByPerson: { statement: "I said ten", statedAt: at.toISOString() },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await facts.set(
      { ...agent, actorType: "user", actorId: userId },
      { facts: [{ fact: "commitments", expectedRevision: null, amountCents: 0 }] },
    );
    await expect(
      facts.set(agent, {
        facts: [{ fact: "commitments", expectedRevision: 1, amountCents: 10, basis: "guess" }],
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect((await facts.read(userId)).facts[0]).toMatchObject({
      amountCents: 0,
      source: "person",
      revision: 1,
    });
    expect((await position.readPosition(userId, scope)).committed).toMatchObject({
      cents: 0,
      quality: "verified",
    });
  });

  it("withholds obsolete inference without resetting revision and distrusts legacy attribution", async () => {
    const { userId, accountId } = await owner();
    await seed(userId, accountId);
    const { facts, position } = services();
    await facts.inferMissing(userId);
    await database.db
      .delete(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    await database.db
      .delete(financeBalanceSnapshots)
      .where(eq(financeBalanceSnapshots.userId, userId));
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]).toMatchObject({
      state: "missing",
      amountCents: null,
      revision: 2,
    });
    await facts.inferMissing(userId);
    expect((await facts.read(userId)).facts[0]?.revision).toBe(2);
    await database.db
      .update(financePersonFacts)
      .set({
        source: "person",
        recordedBy: "agent",
        recordedById: "legacy-agent",
        evidence: [],
        amountCents: 10,
      })
      .where(eq(financePersonFacts.userId, userId));
    expect((await facts.read(userId)).facts[0]).toMatchObject({
      source: "agent",
      state: "inferred",
    });
    expect((await position.readPosition(userId, scope)).committed.quality).toBe("qualified");
  });

  it("rolls back fact writes when atomic question reconciliation fails", async () => {
    const { userId } = await owner();
    const questions = createFinancePersonFactQuestions({ db: database.db, now });
    const facts = createFinancePersonFactsService({
      db: database.db,
      now,
      questions: {
        ...questions,
        raise: async () => {
          throw new Error("question write failed");
        },
      },
    });
    await expect(
      facts.set(
        { actorId: userId, actorType: "user", scopes: new Set(), userId },
        { facts: [{ fact: "commitments", amountCents: 123, expectedRevision: null }] },
      ),
    ).rejects.toThrow("question write failed");
    expect((await facts.read(userId)).facts[0]).toMatchObject({
      revision: null,
      amountCents: null,
    });
  });

  it("rejects a stale agent after an owner correction and isolates a second principal's GET and PUT", async () => {
    const { userId } = await owner();
    const second = await owner();
    const { facts } = services();
    const agent: Principal = { actorId: "agent", actorType: "agent", scopes: new Set(), userId };
    await facts.set(agent, {
      facts: [{ fact: "commitments", expectedRevision: null, amountCents: 10, basis: "estimate" }],
    });
    await facts.set(
      { ...agent, actorId: userId, actorType: "user" },
      { facts: [{ fact: "commitments", expectedRevision: 1, amountCents: 20 }] },
    );
    await expect(
      facts.set(agent, {
        facts: [
          { fact: "commitments", expectedRevision: 1, amountCents: 30, basis: "stale estimate" },
        ],
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    const principal: Principal = {
      actorId: second.userId,
      userId: second.userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "isolation");
      await next();
    });
    app.onError(errorResponse);
    registerFinancePersonFactRoutes({ app, service: facts });
    const response = await app.request("/v1/finances/person-facts");
    expect(await response.json()).toMatchObject({
      facts: [{ amountCents: null }, { amountCents: null }],
    });
    const written = await app.request("/v1/finances/person-facts", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        facts: [{ fact: "commitments", expectedRevision: null, amountCents: 99 }],
      }),
    });
    expect(written.status).toBe(200);
    expect((await facts.read(userId)).facts[0]).toMatchObject({
      amountCents: 20,
      revision: 2,
      source: "person",
    });
    expect((await facts.read(second.userId)).facts[0]).toMatchObject({
      amountCents: 99,
      revision: 1,
    });
  });

  it("serializes concurrent creation and rejects the whole stale batch", async () => {
    const { userId } = await owner();
    const { facts } = services();
    const principal: Principal = { actorId: userId, actorType: "user", scopes: new Set(), userId };
    const results = await Promise.allSettled(
      [10, 20].map((amountCents) =>
        facts.set(principal, {
          facts: [{ fact: "commitments", amountCents, expectedRevision: null }],
        }),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    await expect(
      facts.set(principal, {
        facts: [
          { fact: "protection_policy", amountCents: 30, expectedRevision: null },
          { fact: "commitments", amountCents: 40, expectedRevision: null },
        ],
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await facts.read(userId)).facts[1]).toMatchObject({ state: "missing", revision: null });
  });

  it("keeps agent judgment qualified and an unanswered confirmation question", async () => {
    const { userId } = await owner();
    const { facts, position } = services();
    await facts.set(
      { actorId: "agent", actorType: "agent", scopes: new Set(), userId },
      {
        facts: [
          { fact: "commitments", amountCents: 0, expectedRevision: null, basis: "estimated" },
        ],
      },
    );
    expect((await position.readPosition(userId, scope)).committed).toMatchObject({
      cents: 0,
      quality: "qualified",
    });
    expect(await openQuestions(userId)).toHaveLength(2);
  });

  it("reconciles questions against current facts, not a stale missing list", async () => {
    const { userId } = await owner();
    const { facts, questions } = services();
    const principal: Principal = {
      actorId: userId,
      actorType: "user",
      scopes: new Set<AccessScope>(),
      userId,
    };
    await facts.set(principal, {
      facts: [{ fact: "protection_policy", expectedRevision: null, amountCents: 1_000 }],
    });
    // A caller that looked before the floor was set still lists it missing.
    const raised = await questions.raise(userId, ["commitments", "protection_policy"]);
    expect(raised).toMatchObject({ missing: ["commitments"], inferred: [], resolved: 0 });
    expect(raised.questionIds).toHaveLength(1);
    expect((await openQuestions(userId)).map((item) => item.source?.remoteId)).toEqual([
      "finance_person_fact:commitments",
    ]);
  });

  it("refuses an agent value with neither a basis nor the person's words", async () => {
    const { userId } = await owner();
    const { facts } = services();
    const agent: Principal = {
      actorId: "agent-2",
      actorType: "agent",
      scopes: new Set<AccessScope>(),
      userId,
    };
    await expect(
      facts.set(agent, {
        facts: [{ fact: "commitments", expectedRevision: null, amountCents: 10_000 }],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const owned: Principal = { ...agent, actorId: userId, actorType: "user" };
    await expect(
      facts.set(owned, {
        facts: [
          {
            fact: "commitments",
            expectedRevision: null,
            amountCents: 10_000,
            statedByPerson: { statement: "ten", statedAt: at.toISOString() },
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    // With no evidence, both amounts remain unavailable.
    await expect(facts.inferMissing(userId)).resolves.toEqual({
      inferred: [],
      missing: ["commitments", "protection_policy"],
    });
    expect((await facts.read(userId)).facts.map((fact) => fact.amountCents)).toEqual([null, null]);
  });
});
