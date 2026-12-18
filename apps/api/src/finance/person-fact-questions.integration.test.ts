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
  let at = new Date("2026-12-01T12:00:00Z");
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("expires on day 15, suppresses scheduled and manual replay, and reopens only changed evidence", async () => {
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
    await database.db
      .insert(financePersonFacts)
      .values({
        userId: owner.id,
        fact: "commitments",
        amountCents: 10000,
        source: "inferred",
        basis: "Upcoming bills",
        evidence: [],
        recordedBy: "system",
        recordedById: "finance-inference",
      });
    const first = await questions.raise(owner.id, []);
    expect(first.created).toBe(1);
    expect(first.questionIdsByFact.commitments).toBe(first.inferredQuestionIds[0]);
    at = new Date("2026-12-14T12:00:00Z");
    expect((await questions.raise(owner.id, [])).inferredQuestionIds).toEqual(
      first.inferredQuestionIds,
    );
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
  });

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
      await tx
        .insert(financePersonFacts)
        .values({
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
});
