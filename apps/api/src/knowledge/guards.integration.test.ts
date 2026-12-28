import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  goals,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import {
  type KnowledgeLifecycleInput,
  type KnowledgeMutationInput,
  type KnowledgeRecord,
  knowledgeReceiptSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { hashToken } from "../security.js";
import type { Principal } from "../types.js";
import { createKnowledgeLifecycleService } from "./lifecycle-service.js";
import { createKnowledgePurgeService } from "./purge-service.js";
import { createKnowledgeRecordService } from "./record-service.js";
import { createKnowledgeSearchService } from "./search-service.js";
import { createKnowledgeTagService } from "./tag-service.js";

/** A lifecycle action without the record identity the fixture fills in. */
type Action = KnowledgeLifecycleInput extends infer Input
  ? Input extends KnowledgeLifecycleInput
    ? Omit<Input, "recordId" | "expectedRevision" | "mutationKey">
    : never
  : never;

function fact(
  value: string,
  tags: string[],
  overrides?: Partial<KnowledgeMutationInput>,
): KnowledgeMutationInput {
  return {
    mutationKey: randomUUID(),
    content: {
      kind: "fact",
      value: {
        subject: `Fixture ${randomUUID()}`,
        predicate: "detail",
        value: { type: "string", value },
      },
    },
    scope: { workspace: null },
    tags,
    evidence: [{ type: "statement", wording: "The owner stated this explicitly." }],
    ...overrides,
  };
}

// Each case chains several locked memory transactions; allow headroom on a busy shared host.
describe("memory guard paths", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const fixtureIds: string[] = [];
  let clock = new Date("2026-11-15T12:00:00Z");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterEach(async () => {
    for (const id of fixtureIds.splice(0)) await database.db.delete(users).where(eq(users.id, id));
  });
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture() {
    const userId = randomUUID();
    fixtureIds.push(userId);
    const sessionId = randomUUID();
    const scopes = ["knowledge:read", "knowledge:write"] as const;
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
      expiresAt: new Date("2027-12-01T00:00:00Z"),
    });
    const owner: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      sessionId,
      scopes: new Set(),
    };
    const actorId = randomUUID();
    await database.db.insert(accessTokens).values({
      id: actorId,
      userId,
      name: "Memory agent",
      tokenHash: hashToken(randomUUID()),
      scopes: [...scopes],
    });
    const agent: Principal = { userId, actorId, actorType: "agent", scopes: new Set(scopes) };
    const config = {
      db: database.db,
      now: () => clock,
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
    };
    const records = createKnowledgeRecordService(config);
    const lifecycle = createKnowledgeLifecycleService(config);
    return {
      owner,
      agent,
      records,
      search: createKnowledgeSearchService(config),
      tags: createKnowledgeTagService(config),
      async save(input: KnowledgeMutationInput, principal = owner) {
        return knowledgeReceiptSchema.parse(await records.create(principal, input)).record;
      },
      async get(id: string, principal = owner) {
        const record = await records.get(principal, { id });
        if ("state" in record) throw new Error("The record was purged.");
        return record;
      },
      act(record: Pick<KnowledgeRecord, "id" | "revision">, action: Action, principal = owner) {
        return lifecycle.mutate(principal, {
          ...action,
          recordId: record.id,
          expectedRevision: record.revision,
          mutationKey: randomUUID(),
        } as KnowledgeLifecycleInput);
      },
      merge(from: string, into: string, principal: Principal = agent) {
        return createKnowledgeTagService(config).merge(principal, {
          from,
          into,
          mutationKey: randomUUID(),
        });
      },
    };
  }

  afterEach(() => {
    clock = new Date("2026-11-15T12:00:00Z");
  });

  it("refuses to merge a tag that does not exist", async () => {
    const f = await fixture();
    await expect(f.merge("nothing", "finances", f.owner)).rejects.toMatchObject({ status: 404 });
  });

  it("merges and restores a tag that no memory carries any more", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    await f.act(saved, { action: "revise", content: saved.content, tags: ["rent"] });
    expect((await f.get(saved.id)).tags).toEqual(["rent"]);
    const merged = await f.merge("money", "finances", f.owner);
    expect(merged).toMatchObject({ from: "money", into: "finances", undoneAt: null });
    const undone = await f.tags.unmerge(f.owner, {
      mergeId: merged.mergeId,
      mutationKey: randomUUID(),
    });
    expect(undone.undoneAt).not.toBeNull();
    expect((await f.tags.index(f.owner)).tags).toEqual([{ name: "rent", count: 1 }]);
  });

  it("reports unknown merges and refuses a second undo or a reused undo key", async () => {
    const f = await fixture();
    await expect(
      f.tags.unmerge(f.owner, { mergeId: randomUUID(), mutationKey: randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
    await f.save(fact("Rent", ["money", "rent"]));
    const first = await f.merge("money", "finances", f.owner);
    const second = await f.merge("rent", "housing", f.owner);
    const undoKey = randomUUID();
    await f.tags.unmerge(f.owner, { mergeId: first.mergeId, mutationKey: undoKey });
    await expect(
      f.tags.unmerge(f.owner, { mergeId: first.mergeId, mutationKey: randomUUID() }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      f.tags.unmerge(f.owner, { mergeId: second.mergeId, mutationKey: undoKey }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("keeps an agent away from changing memory the owner disputed", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    await f.act(saved, { action: "dispute" });
    const record = await f.get(saved.id);
    expect(record.status).toBe("disputed");
    await expect(f.act(record, { action: "archive" }, f.agent)).rejects.toMatchObject({
      status: 403,
    });
  });

  it("unarchives disputed memory back to disputed and refuses to unarchive active memory", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    await expect(f.act(saved, { action: "unarchive" })).rejects.toMatchObject({ status: 409 });
    await f.act(saved, { action: "dispute" });
    await f.act(await f.get(saved.id), { action: "archive" });
    const archived = await f.get(saved.id);
    expect(archived.status).toBe("archived");
    await f.act(archived, { action: "unarchive" });
    expect((await f.get(saved.id)).status).toBe("disputed");
  });

  it("refuses changes to superseded memory", async () => {
    const f = await fixture();
    const original = await f.save(fact("Tuesday", ["day"]));
    const replacement = await f.save(fact("Wednesday", ["day"]));
    await f.act(original, { action: "supersede", replacementId: replacement.id });
    const superseded = await f.get(original.id);
    expect(superseded.status).toBe("superseded");
    await expect(f.act(superseded, { action: "dispute" })).rejects.toMatchObject({
      status: 409,
    });
  });

  it("keeps a replaced memory's protections on its replacement", async () => {
    const f = await fixture();
    const original = await f.save(fact("Tuesday", ["day"], { sensitivity: "sensitive" }));
    await f.act(original, { action: "set_access", agentAccess: "blocked" });
    const replacement = await f.save(fact("Wednesday", ["day"], { core: true }));
    await f.act(await f.get(original.id), {
      action: "supersede",
      replacementId: replacement.id,
    });
    const kept = await f.get(replacement.id);
    expect(kept).toMatchObject({
      status: "active",
      revision: 2,
      sensitivity: "sensitive",
      agentAccess: "blocked",
      core: false,
    });
    // Lowering it afterwards is the person's own, separate decision.
    await f.act(kept, { action: "set_sensitivity", sensitivity: "standard" });
    expect(await f.get(replacement.id)).toMatchObject({ sensitivity: "standard" });

    // An ordinary memory changes nothing on its replacement.
    const plain = await f.save(fact("Thursday", ["day"]));
    const next = await f.save(fact("Friday", ["day"], { core: true }));
    await f.act(plain, { action: "supersede", replacementId: next.id });
    expect(await f.get(next.id)).toMatchObject({
      revision: 1,
      sensitivity: "standard",
      agentAccess: "allowed",
      core: true,
    });
  });

  it("revises with an explicit validity window", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    const validity = {
      validFrom: "2026-11-01T00:00:00.000Z",
      validUntil: "2026-12-01T00:00:00.000Z",
    };
    await f.act(saved, { action: "revise", content: saved.content, validity });
    expect(await f.get(saved.id)).toMatchObject(validity);
    const inWindow = await f.search.search(f.owner, {
      timeWindow: { from: "2026-11-10T00:00:00.000Z", to: "2026-11-11T00:00:00.000Z" },
    });
    expect(inWindow.items.map(({ id }) => id)).toEqual([saved.id]);
    const outside = await f.search.search(f.owner, {
      timeWindow: { from: "2027-01-10T00:00:00.000Z", to: "2027-01-11T00:00:00.000Z" },
    });
    expect(outside.items).toEqual([]);
  });

  it("filters search by kind and origin", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    expect((await f.search.search(f.owner, { kind: "fact" })).items.map(({ id }) => id)).toEqual([
      saved.id,
    ]);
    expect((await f.search.search(f.owner, { kind: "preference" })).items).toEqual([]);
    expect((await f.search.search(f.owner, { origin: "inferred" })).items).toEqual([]);
    expect(
      (await f.search.search(f.owner, { origin: "stated" })).items.map(({ id }) => id),
    ).toEqual([saved.id]);
  });

  it("guards Trash restores and repeated trashing", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    await expect(f.act(saved, { action: "restore" })).rejects.toMatchObject({ status: 409 });
    await expect(
      f.act({ id: saved.id, revision: saved.revision + 1 }, { action: "trash" }),
    ).rejects.toMatchObject({ status: 409 });
    await f.act(saved, { action: "trash" });
    await expect(f.act(saved, { action: "trash" })).rejects.toMatchObject({ status: 409 });
    clock = new Date("2027-01-15T12:00:00Z");
    await expect(f.act(saved, { action: "restore" })).rejects.toThrow("past its Trash retention");
  });

  it("requires a signed-in human session for owner-only memory changes", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    const { sessionId: _session, ...sessionless } = f.owner;
    await expect(f.act(saved, { action: "trash" }, sessionless)).rejects.toMatchObject({
      status: 403,
    });
  });
  it("rejects an unverified inbound message as evidence", async () => {
    const f = await fixture();
    await expect(
      f.save(
        fact("Rent", ["money"], {
          evidence: [{ type: "signed_inbound_message", id: randomUUID() }],
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects goal evidence and missing goals", async () => {
    const f = await fixture();
    const goalEvidence = (id: string) =>
      fact("Rent", ["money"], {
        evidence: [{ type: "domain_record", domain: "goals", id, revision: 1 }],
      });
    await expect(f.save(goalEvidence(randomUUID()))).rejects.toMatchObject({ status: 404 });
    const [goal] = await database.db
      .insert(goals)
      .values({ userId: f.owner.userId, title: "Save for a house" })
      .returning();
    if (!goal) throw new Error("Missing goal");
    await expect(f.save(goalEvidence(goal.id))).rejects.toThrow("not supported yet");
    await expect(
      f.save(
        fact("Rent", ["money"], { content: { kind: "goal", value: { goalId: randomUUID() } } }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("requires decision evidence to name a related record", async () => {
    const f = await fixture();
    const decision = (evidenceIds: string[], relatedRecordIds?: string[]) =>
      fact("Rent", ["money"], {
        content: {
          kind: "decision",
          value: { subject: "Housing", option: "Rent", reason: "Flexibility", evidenceIds },
        },
        ...(relatedRecordIds ? { relatedRecordIds } : {}),
      });
    await expect(f.save(decision([randomUUID()]))).rejects.toThrow(
      "Evidence must name an owned related record",
    );
    const basis = await f.save(fact("Lease ends in May", ["housing"]));
    const saved = await f.save(decision([basis.id], [basis.id]));
    expect(saved.relatedRecordIds).toEqual([basis.id]);
  });

  it("rejects malformed search cursors and an invalid cursor key", async () => {
    const f = await fixture();
    await f.save(fact("Rent", ["money"]));
    await f.save(fact("Budget", ["money"]));
    const page = await f.search.search(f.owner, { limit: 1 });
    expect(page.items).toHaveLength(1);
    for (const cursor of ["only.two", "AAAA.BBBB.CCCC", "a+b.c.d"])
      await expect(f.search.search(f.owner, { limit: 1, cursor })).rejects.toMatchObject({
        status: 409,
      });
    const misconfigured = createKnowledgeSearchService({
      db: database.db,
      now: () => clock,
      encryptionKey: Buffer.alloc(8, 1).toString("base64"),
    });
    await expect(misconfigured.search(f.owner, {})).rejects.toMatchObject({ status: 500 });
  });

  it("restores derived decisions and meanings from Trash while their sources stay live", async () => {
    const f = await fixture();
    const basis = await f.save(fact("Lease ends in May", ["housing"]));
    const decision = await f.save(
      fact("Rent", ["money"], {
        content: {
          kind: "decision",
          value: {
            subject: "Housing",
            option: "Rent",
            reason: "Flexibility",
            evidenceIds: [basis.id],
          },
        },
        relatedRecordIds: [basis.id],
      }),
    );
    const meaning = await f.save(
      fact("Lease", ["housing"], {
        content: {
          kind: "entity_meaning",
          value: {
            recordId: basis.id,
            meaning: "The current apartment lease",
            purpose: "planning",
          },
        },
      }),
    );
    for (const record of [decision, meaning]) {
      await f.act(record, { action: "trash" });
      const trashed = await f.get(record.id);
      await f.act(trashed, { action: "restore" });
      expect((await f.get(record.id)).status).toBe("active");
    }
  });

  it("leaves expired Trash for the next pass when shutdown has begun", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    await f.act(saved, { action: "trash" });
    const purge = createKnowledgePurgeService({
      db: database.db,
      now: () => new Date("2027-02-15T12:00:00Z"),
    });
    const controller = new AbortController();
    controller.abort();
    const stopped = await purge.purgeExpired({ limit: 10, signal: controller.signal });
    expect(stopped.purged).toBe(0);
    expect(stopped.selected).toBeGreaterThan(0);
    expect((await f.get(saved.id)).id).toBe(saved.id);
    expect((await purge.purgeExpired({ limit: 10 })).purged).toBeGreaterThan(0);
    await expect(f.get(saved.id)).rejects.toThrow("purged");
  });

  it("hides workspace-restricted memory from an agent without that workspace", async () => {
    const f = await fixture();
    const saved = await f.save(fact("Rent", ["money"]));
    await f.act(saved, { action: "restrict", workspace: "finances" });
    expect((await f.get(saved.id)).scope.workspace).toBe("finances");
    await expect(f.get(saved.id, f.agent)).rejects.toMatchObject({ status: 404 });
  });

  it("lets an agent reuse one visible alias for several spellings in a save", async () => {
    const f = await fixture();
    const hidden = await f.save(fact("Private", ["money"]));
    await f.act(hidden, { action: "set_access", agentAccess: "blocked" });
    await f.save(fact("Rent", ["money"]));
    await f.merge("money", "finances", f.owner);
    const saved = await f.save(fact("Savings", ["money", "moneys"], { evidence: [] }), f.agent);
    expect(saved.tags).toEqual(["finances"]);
  });
});
