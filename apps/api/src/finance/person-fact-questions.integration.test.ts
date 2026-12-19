import { resolve } from "node:path";
import {
  attentionItems,
  createDatabaseClient,
  financePersonFacts,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinancePersonFactQuestions } from "./person-fact-questions.js";

describe.sequential("Finance question replay", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  const at = new Date("2026-12-01T12:00:00Z");
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  }, 60_000);

  it("creates the first missing-fact question once with no prior history", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "First question owner",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const history = () =>
      database.db.select().from(attentionItems).where(eq(attentionItems.userId, owner.id));
    expect(await history()).toEqual([]);
    const questions = createFinancePersonFactQuestions({ db: database.db, now: () => at });
    const first = await questions.raise(owner.id, ["commitments"]);
    expect(first.created).toBe(1);
    expect(first.questionIds).toHaveLength(1);
    const second = await questions.raise(owner.id, ["commitments"]);
    expect(second.created).toBe(0);
    expect(second.questionIds).toEqual(first.questionIds);
    expect(await history()).toHaveLength(1);
  }, 30_000);

  it("expires on day 15, suppresses scheduled and manual replay, and reopens only changed evidence", async () => {
    let at = new Date("2026-12-01T12:00:00Z");
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Question owner",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const questions = createFinancePersonFactQuestions({ db: database.db, now: () => at });
    await database.db.insert(financePersonFacts).values({
      userId: owner.id,
      fact: "commitments",
      amountCents: 10000,
      source: "inferred",
      basis:
        "1 active recurring item is due from 2026-12-01 before the next payday on 2026-12-30, totaling $100.00.",
      evidence: ["2026-12-28 Electric $100.00"],
      recordedBy: "system",
      recordedById: "finance-inference",
    });
    const first = await questions.raise(owner.id, []);
    expect(first.created).toBe(1);
    expect(first.questionIdsByFact.commitments).toBe(first.inferredQuestionIds[0]);
    for (let day = 2; day <= 14; day += 1) {
      const date = `2026-12-${String(day).padStart(2, "0")}`;
      at = new Date(`${date}T12:00:00Z`);
      await database.db
        .update(financePersonFacts)
        .set({
          basis: `1 active recurring item is due from ${date} before the next payday on 2026-12-30, totaling $100.00.`,
        })
        .where(eq(financePersonFacts.userId, owner.id));
      expect((await questions.raise(owner.id, [])).inferredQuestionIds).toEqual(
        first.inferredQuestionIds,
      );
    }
    at = new Date("2026-12-15T12:00:00Z");
    expect((await questions.raise(owner.id, [])).inferredQuestionIds).toEqual([]);
    for (let run = 0; run < 3; run += 1)
      expect((await questions.raise(owner.id, [])).created).toBe(0);
    expect(await questions.openQuestionIds(owner.id)).toEqual({});
    await database.db
      .update(financePersonFacts)
      .set({ amountCents: 20000 })
      .where(eq(financePersonFacts.userId, owner.id));
    const changed = await questions.raise(owner.id, []);
    expect(changed.created).toBe(1);
    expect(changed.inferredQuestionIds).not.toEqual(first.inferredQuestionIds);
    expect((await questions.raise(owner.id, [])).created).toBe(0);
    // A bill due-date move is material even when the amount is unchanged.
    at = new Date("2026-12-29T12:00:00Z");
    await questions.raise(owner.id, []);
    await database.db
      .update(financePersonFacts)
      .set({ evidence: ["2026-12-29 Electric $100.00"] })
      .where(eq(financePersonFacts.userId, owner.id));
    expect((await questions.raise(owner.id, [])).created).toBe(1);
  }, 30_000);

  it("reconciles unsupported facts as missing inside a caller transaction", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Unsupported owner",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const questions = createFinancePersonFactQuestions({ db: database.db, now: () => at });
    await database.db.transaction(async (tx) => {
      await tx.insert(financePersonFacts).values({
        userId: owner.id,
        fact: "commitments",
        amountCents: 10000,
        source: "inferred",
        basis: "Unavailable",
        evidence: ["finance_inference_unsupported"],
        recordedBy: "system",
        recordedById: "finance-inference",
      });
      const raised = await questions.raise(owner.id, ["commitments"], tx);
      expect(raised.missing).toEqual(["commitments"]);
      expect(raised.inferred).toEqual([]);
      expect(await questions.openQuestionIds(owner.id, tx)).toEqual(raised.questionIdsByFact);
    });
    const rows = await database.db
      .select()
      .from(attentionItems)
      .where(eq(attentionItems.userId, owner.id));
    expect(rows).toHaveLength(1);
  });
  it("does not reopen an expired agent estimate when only prose changes", async () => {
    let at = new Date("2026-12-01T12:00:00Z");
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Agent estimate owner",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const questions = createFinancePersonFactQuestions({ db: database.db, now: () => at });
    await database.db.insert(financePersonFacts).values({
      userId: owner.id,
      fact: "commitments",
      amountCents: 10000,
      source: "agent",
      basis: "First wording",
      evidence: [],
      recordedBy: "agent",
      recordedById: "agent",
    });
    expect((await questions.raise(owner.id, [])).created).toBe(1);
    at = new Date("2026-12-15T12:00:00Z");
    await database.db
      .update(financePersonFacts)
      .set({ basis: "Same estimate, new wording" })
      .where(eq(financePersonFacts.userId, owner.id));
    expect((await questions.raise(owner.id, [])).created).toBe(0);
    expect(await questions.openQuestionIds(owner.id)).toEqual({});
  }, 30_000);
});
