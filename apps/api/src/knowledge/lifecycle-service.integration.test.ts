import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  goals,
  knowledgeDerivations,
  knowledgeOwnerEpochs,
  knowledgeRecords,
  knowledgeRevisionMetadata,
  knowledgeRevisions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  type KnowledgeMutationInput,
  knowledgeReceiptSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { hashToken } from "../security.js";
import type { Principal } from "../types.js";
import { requireKnowledgeOwner } from "./access.js";
import { createKnowledgeLifecycleService } from "./lifecycle-service.js";
import { createKnowledgeRecordService } from "./record-service.js";

describe("knowledge lifecycle", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const now = () => new Date("2026-11-12T12:00:00Z");
  const records = () => createKnowledgeRecordService({ db: database.db, now });
  const lifecycle = () => createKnowledgeLifecycleService({ db: database.db, now });
  const save = async (principal: Principal, request: KnowledgeMutationInput) =>
    knowledgeReceiptSchema.parse(await records().create(principal, request));
  const epoch = async (userId: string) => {
    const [row] = await database.db
      .select()
      .from(knowledgeOwnerEpochs)
      .where(eq(knowledgeOwnerEpochs.userId, userId));
    return row?.epoch;
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture(scopes: AccessScope[] = ["knowledge:read", "knowledge:write"]) {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
    });
    async function addAgent(): Promise<Principal> {
      const actorId = randomUUID();
      await database.db.insert(accessTokens).values({
        id: actorId,
        userId,
        name: "Knowledge caller",
        tokenHash: hashToken(randomUUID()),
        scopes,
      });
      return { userId, actorId, actorType: "agent", scopes: new Set(scopes) };
    }
    const human: Principal = { userId, actorId: userId, actorType: "user", scopes: new Set() };
    return { human, agent: await addAgent(), addAgent };
  }

  const input = (
    value: string,
    overrides: Partial<KnowledgeMutationInput> = {},
  ): KnowledgeMutationInput => ({
    mutationKey: randomUUID(),
    content: {
      kind: "fact",
      value: { subject: "Person", predicate: "preferred day", value: { type: "string", value } },
    },
    scope: { workspace: null },
    sensitivity: "standard",
    purposes: ["planning", "review"],
    evidence: [{ type: "statement", wording: `I prefer ${value}.` }],
    relatedRecordIds: [],
    ...overrides,
  });

  it("owner_correction_wins_and_stale_agent_cannot_overwrite", async () => {
    const { human, agent } = await fixture();
    const saved = await save(human, input("Tuesday"));
    expect(saved.record).toMatchObject({
      revision: 1,
      origin: "stated",
      acceptance: { kind: "owner" },
    });
    const correction = {
      action: "revise" as const,
      recordId: saved.record.id,
      expectedRevision: 1,
      mutationKey: randomUUID(),
      content: input("Wednesday").content,
      evidence: [{ type: "statement" as const, wording: "I now prefer Wednesday." }],
    };
    const oldEpoch = await epoch(human.userId);
    const corrected = await lifecycle().mutate(human, correction);
    expect(corrected).toMatchObject({
      outcome: "readable",
      record: { revision: 2, content: correction.content, status: "active" },
    });
    expect(await lifecycle().mutate(human, correction)).toEqual(corrected);
    expect(await epoch(human.userId)).toBe((oldEpoch ?? 0) + 1);
    await expect(
      lifecycle().mutate(agent, { ...correction, mutationKey: randomUUID() }),
    ).rejects.toMatchObject({
      status: 409,
      details: { current: { revision: 2, content: correction.content } },
    });
    const history = await database.db
      .select()
      .from(knowledgeRevisions)
      .where(eq(knowledgeRevisions.recordId, saved.record.id));
    expect(history.find((row) => row.revision === 1)?.snapshot.sources).toEqual(
      saved.record.sources,
    );
    expect(await records().get(agent, { id: saved.record.id, purpose: "planning" })).toMatchObject({
      revision: 2,
      content: correction.content,
    });
  });

  it("conflicting_claims_remain_visible", async () => {
    const { human } = await fixture();
    const first = await save(
      human,
      input("Tuesday", {
        validity: { validFrom: "2026-11-01T00:00:00Z", validUntil: "2026-12-01T00:00:00Z" },
      }),
    );
    const overlapping = await save(
      human,
      input("Wednesday", {
        validity: { validFrom: "2026-11-12T00:00:00Z", validUntil: "2026-11-22T00:00:00Z" },
      }),
    );
    const later = await save(
      human,
      input("Thursday", {
        validity: { validFrom: "2026-12-01T00:00:00Z", validUntil: null },
      }),
    );
    expect(
      (await records().get(human, { id: first.record.id, purpose: "planning" })).conflictRecordIds,
    ).toEqual([overlapping.record.id]);
    expect(overlapping.record.conflictRecordIds).toEqual([first.record.id]);
    expect(later.record.conflictRecordIds).toEqual([]);
  });
  it("keeps sensitive agent proposals private across confirmation and receipt replay", async () => {
    const { human, agent } = await fixture();
    const request = input("Allow automatic purchases", {
      sensitivity: "sensitive",
      evidence: [
        {
          type: "statement",
          wording: "Allow automatic purchases.",
          sessionRef: "s",
          messageRef: "m",
        },
      ],
    });
    const saved = await records().create(agent, request);
    expect(saved).toEqual({
      outcome: "pending_owner_review",
      receiptId: expect.any(String),
      recordId: expect.any(String),
    });
    const ownerRecord = await records().get(human, { id: saved.recordId, purpose: "planning" });
    expect(ownerRecord).toMatchObject({ status: "proposed", origin: "stated", acceptance: null });
    const confirm = {
      action: "confirm" as const,
      recordId: saved.recordId,
      expectedRevision: 1,
      mutationKey: randomUUID(),
    };
    for (const operation of [
      confirm,
      {
        ...confirm,
        action: "restrict" as const,
        restrictions: { purposes: ["planning"] as ["planning"] },
      },
    ]) {
      await expect(lifecycle().mutate(agent, operation)).rejects.toMatchObject({ status: 403 });
    }
    expect(() => requireKnowledgeOwner(agent)).toThrow(expect.objectContaining({ status: 403 }));
    const tokens = await database.db
      .select()
      .from(accessTokens)
      .where(eq(accessTokens.userId, human.userId));
    expect(await lifecycle().mutate(human, confirm)).toMatchObject({
      record: {
        revision: 2,
        status: "active",
        acceptance: { kind: "owner" },
        author: ownerRecord.author,
      },
    });
    expect(
      await database.db.select().from(accessTokens).where(eq(accessTokens.userId, human.userId)),
    ).toEqual(tokens);
    expect(await records().create(agent, request)).toEqual(saved);
    await expect(
      records().get(agent, { id: saved.recordId, purpose: "planning" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("handles missing source evidence separately from contributor revocation", async () => {
    const { human, agent, addAgent } = await fixture();
    const source = await save(human, input("Tuesday"));
    const request = input("Wednesday", {
      evidence: [
        { type: "statement", wording: "I prefer Wednesday." },
        { type: "domain_record", domain: "knowledge", id: source.record.id, revision: 1 },
      ],
    });
    const copied = await save(human, request);
    const contributionRequest = input("Tuesday", {
      evidence: [{ type: "statement", wording: "Tuesday.", sessionRef: "s", messageRef: "m" }],
    });
    const contribution = await save(agent, contributionRequest);
    await database.db
      .update(accessTokens)
      .set({ revokedAt: now() })
      .where(eq(accessTokens.id, agent.actorId));
    await expect(records().create(agent, contributionRequest)).rejects.toMatchObject({
      status: 403,
    });
    expect(
      await records().get(human, { id: contribution.record.id, purpose: "planning" }),
    ).toMatchObject({
      sources: [{ classification: "agent_recorded_statement", actorId: agent.actorId }],
    });

    await database.db.delete(knowledgeRecords).where(eq(knowledgeRecords.id, source.record.id));
    expect(await records().get(human, { id: copied.record.id, purpose: "planning" })).toMatchObject(
      {
        content: request.content,
        sources: [{ classification: "owner_statement" }, { availability: "unavailable" }],
      },
    );
    const reader = await addAgent();
    expect(
      await records().get(reader, { id: contribution.record.id, purpose: "planning" }),
    ).toMatchObject({
      sources: [{ actorId: agent.actorId }],
    });
    await expect(
      records().get(reader, { id: copied.record.id, purpose: "planning" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rejects wrong-owner mutations, supersession cycles and changed-key reuse", async () => {
    const { human } = await fixture();
    const other = await fixture();
    const first = await save(human, input("Tuesday"));
    const second = await save(human, input("Wednesday"));
    const request = {
      action: "supersede" as const,
      recordId: first.record.id,
      expectedRevision: 1,
      replacementId: second.record.id,
      mutationKey: randomUUID(),
    };
    await expect(lifecycle().mutate(other.human, request)).rejects.toMatchObject({ status: 404 });
    const superseded = await lifecycle().mutate(human, request);
    expect(superseded).toMatchObject({
      record: { status: "superseded", supersededBy: second.record.id },
    });
    expect(await lifecycle().mutate(human, request)).toEqual(superseded);
    await expect(
      lifecycle().mutate(human, { ...request, replacementId: first.record.id }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      lifecycle().mutate(human, {
        ...request,
        recordId: second.record.id,
        replacementId: first.record.id,
        mutationKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("keeps owner-confirmed content active while an agent proposes a correction", async () => {
    const { human, agent } = await fixture();
    const accepted = await save(human, input("Tuesday"));
    const proposal = await lifecycle().mutate(agent, {
      action: "revise",
      recordId: accepted.recordId,
      expectedRevision: 1,
      mutationKey: randomUUID(),
      content: input("Wednesday").content,
    });
    expect(proposal).toMatchObject({
      outcome: "readable",
      record: {
        revision: 1,
        status: "proposed",
        origin: "inferred",
        conflictRecordIds: [accepted.recordId],
      },
    });
    expect(proposal.recordId).not.toBe(accepted.recordId);
    expect(
      await database.db
        .select()
        .from(knowledgeDerivations)
        .where(eq(knowledgeDerivations.recordId, proposal.recordId)),
    ).toMatchObject([
      { kind: "revision_proposal", sourceRecordId: accepted.recordId, sourceRevision: 1 },
    ]);
    expect(
      await records().get(agent, { id: accepted.recordId, purpose: "planning" }),
    ).toMatchObject({
      revision: 1,
      status: "active",
      content: accepted.record.content,
      conflictRecordIds: [proposal.recordId],
    });
  });

  it("keeps inherited restrictions when an owner replaces some evidence", async () => {
    const { human, agent } = await fixture();
    const related = await save(human, input("Tuesday"));
    const record = await save(human, input("Wednesday", { relatedRecordIds: [related.recordId] }));
    const corrected = await lifecycle().mutate(human, {
      action: "revise",
      recordId: record.recordId,
      expectedRevision: 1,
      mutationKey: randomUUID(),
      content: input("Thursday").content,
      relatedRecordIds: [],
      evidence: [{ type: "statement", wording: "Thursday." }],
    });
    expect(corrected).toMatchObject({ record: { revision: 2, relatedRecordIds: [] } });
    await lifecycle().mutate(human, {
      action: "restrict",
      recordId: related.recordId,
      expectedRevision: 1,
      mutationKey: randomUUID(),
      restrictions: { purposes: ["planning"] },
    });
    await expect(
      records().get(agent, { id: record.recordId, purpose: "review" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await records().get(agent, { id: record.recordId, purpose: "planning" })).toMatchObject({
      revision: 2,
    });
  });

  it("projects legacy origin on read and preserves the raw revision when adding a sidecar", async () => {
    const { human, agent } = await fixture();
    const saved = await save(agent, input("Tuesday", { evidence: [] }));
    await database.db
      .delete(knowledgeRevisionMetadata)
      .where(eq(knowledgeRevisionMetadata.recordId, saved.recordId));
    const [legacy] = await database.db
      .select()
      .from(knowledgeRevisions)
      .where(eq(knowledgeRevisions.recordId, saved.recordId));
    expect(legacy?.snapshot).not.toHaveProperty("origin");
    expect(await records().get(human, { id: saved.recordId, purpose: "planning" })).toMatchObject({
      origin: "inferred",
      acceptance: null,
    });
    const confirmed = await lifecycle().mutate(human, {
      action: "confirm",
      recordId: saved.recordId,
      expectedRevision: 1,
      mutationKey: randomUUID(),
    });
    expect(confirmed).toMatchObject({
      record: {
        origin: "inferred",
        acceptance: { kind: "owner" },
        content: legacy?.snapshot.content,
      },
    });
    const versions = await database.db
      .select()
      .from(knowledgeRevisions)
      .where(eq(knowledgeRevisions.recordId, saved.recordId));
    expect(versions.find((row) => row.revision === 1)).toEqual(legacy);
    expect(
      await database.db
        .select()
        .from(knowledgeRevisionMetadata)
        .where(eq(knowledgeRevisionMetadata.recordId, saved.recordId)),
    ).toHaveLength(2);
  });
  it("bumps the knowledge epoch when a referenced external goal is deleted", async () => {
    const { human, agent } = await fixture(["knowledge:read", "knowledge:write", "goals:read"]);
    const [goal] = await database.db
      .insert(goals)
      .values({ userId: human.userId, title: "Canonical goal" })
      .returning();
    if (!goal) throw new Error("Goal fixture was not created.");
    const request = input("Tuesday", { content: { kind: "goal", value: { goalId: goal.id } } });
    const saved = await save(human, request);
    expect(await records().get(agent, { id: saved.recordId, purpose: "planning" })).toMatchObject({
      evidenceAvailable: true,
    });
    const before = await epoch(human.userId);
    await database.db.delete(goals).where(eq(goals.id, goal.id));
    expect(await epoch(human.userId)).toBe((before ?? 0) + 1);
    expect(await records().get(human, { id: saved.recordId, purpose: "planning" })).toMatchObject({
      content: request.content,
      evidenceAvailable: false,
    });
    await expect(
      records().get(agent, { id: saved.recordId, purpose: "planning" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("normalizes claim identifiers while retaining distinct typed values", async () => {
    const { human, agent } = await fixture();
    const first = await save(
      human,
      input("Tuesday", {
        content: {
          kind: "fact",
          value: {
            subject: "Pe\u0301rson",
            predicate: "Preferred   Day",
            value: { type: "string", value: "Tuesday" },
          },
        },
      }),
    );
    const second = await save(
      human,
      input("tuesday", {
        content: {
          kind: "fact",
          value: {
            subject: "PÉRSON",
            predicate: "preferred day",
            value: { type: "string", value: "tuesday" },
          },
        },
        sensitivity: "sensitive",
      }),
    );
    expect(second.record.claimKey).toEqual(first.record.claimKey);
    expect(second.record.conflictRecordIds).toEqual([first.recordId]);
    expect(
      (await records().get(agent, { id: first.recordId, purpose: "planning" })).conflictRecordIds,
    ).toEqual([]);
  });
  it("denies readable receipt replay when the owner makes the record sensitive", async () => {
    const { human, agent } = await fixture();
    const request = input("Tuesday", { evidence: [] });
    const saved = await save(agent, request);
    await lifecycle().mutate(human, {
      action: "restrict",
      recordId: saved.recordId,
      expectedRevision: 1,
      mutationKey: randomUUID(),
      restrictions: { sensitivity: "sensitive" },
    });
    await expect(records().create(agent, request)).rejects.toMatchObject({ status: 403 });
    expect(await records().get(human, { id: saved.recordId, purpose: "planning" })).toMatchObject({
      revision: 2,
      sensitivity: "sensitive",
    });
  });
});
