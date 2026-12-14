import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { WorkRef, WorkSnapshot } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import type { Principal } from "../types.js";
import type { WorkAdapter } from "./adapters.js";
import { createWorkClaimService } from "./claim-service.js";

describe("durable work claims", () => {
  let container: StartedPostgreSqlContainer;
  let client: DatabaseClient;
  let owner: Principal;
  let work: WorkRef;
  let snapshot: WorkSnapshot;
  let clock: Date;
  let service: ReturnType<typeof createWorkClaimService>;
  let receiptChecks: number;
  let adapter: WorkAdapter;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    client = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(client.db, resolve("packages/database/migrations"));
    // Proposal-only until integration owns migration publication; does not replace migration acceptance.
    await client.db.execute(
      sql.raw(await readFile(new URL("./schema-proposal.sql", import.meta.url), "utf8")),
    );
  }, 120_000);
  afterAll(async () => {
    await client?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    const userId = randomUUID();
    await client.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Claim owner",
      passwordHash: "not-a-login-hash",
    });
    owner = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["tasks:read", "tasks:write"]),
    };
    work = { domain: "tasks", kind: "question", id: randomUUID() };
    snapshot = { ref: work, revision: "1", state: "actionable" };
    clock = new Date("2026-10-25T12:00:00Z");
    receiptChecks = 0;
    adapter = {
      domain: "tasks",
      kinds: ["question"],
      readScope: "tasks:read",
      writeScope: "tasks:write",
      async admit(tx, principal) {
        await tx.execute(sql`SELECT id FROM users WHERE id=${principal.userId} FOR UPDATE`);
      },
      async authorize() {},
      async inspect(principal) {
        if (principal.userId !== owner.userId) throw new Error("Wrong owner");
        return snapshot;
      },
      async validateDisposition(_tx, _principal, input) {
        receiptChecks++;
        if (input.disposition === "completed" && input.receiptRefs.length !== 1)
          throw new Error("Missing native receipt");
        return input;
      },
    };
    service = createWorkClaimService({ db: client.db, adapters: [adapter], now: () => clock });
  });
  const key = () => randomUUID();
  async function claim() {
    return service.claimWork(owner, { work, expectedRevision: "1", mutationKey: key() });
  }
  it("one_live_claim_and_no_replay_after_expiry", async () => {
    const race = await Promise.allSettled([claim(), claim()]);
    expect(race.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const lease = race.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    )[0];
    if (!lease) throw new Error("Expected winning claim");
    expect(new Date(lease.expiresAt).getTime() - clock.getTime()).toBe(300_000);
    clock = new Date(clock.getTime() + 300_000);
    const next = await claim();
    expect(next.fence).toBe(lease.fence + 1);
    await expect(
      service.renewWorkClaim(owner, {
        work,
        claimId: lease.id,
        fence: lease.fence,
        expectedRevision: "1",
        mutationKey: key(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    const input = {
      work,
      claimId: next.id,
      fence: next.fence,
      expectedRevision: "1",
      mutationKey: key(),
      disposition: "completed" as const,
      receiptRefs: [{ operation: "tasks.answer", id: key() }],
    };
    const result = await service.recordWorkResult(owner, input);
    service = createWorkClaimService({ db: client.db, adapters: [adapter], now: () => clock });
    expect(await service.recordWorkResult(owner, input)).toEqual(result);
    expect(receiptChecks).toBe(1);
    snapshot = { ...snapshot, revision: "2", state: "completed" };
    await expect(claim()).rejects.toMatchObject({ status: 409 });
  });
  it("rejects changed requests, manual revisions, uncertain effects and read-only holders", async () => {
    const mutationKey = key();
    const lease = await service.claimWork(owner, { work, expectedRevision: "1", mutationKey });
    await expect(
      service.claimWork(owner, { work, expectedRevision: "2", mutationKey }),
    ).rejects.toMatchObject({ status: 409 });
    snapshot = { ...snapshot, revision: "2" };
    await expect(
      service.renewWorkClaim(owner, {
        work,
        claimId: lease.id,
        fence: lease.fence,
        expectedRevision: "1",
        mutationKey: key(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    clock = new Date(clock.getTime() + 300_001);
    snapshot = { ...snapshot, revision: "1", state: "uncertain" };
    await expect(claim()).rejects.toMatchObject({ status: 409 });
    await expect(
      service.claimWork(
        { ...owner, scopes: new Set(["tasks:read"]) },
        { work, expectedRevision: "1", mutationKey: key() },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("release cancels the fence and requires verified native receipts", async () => {
    const lease = await claim();
    const action = {
      work,
      claimId: lease.id,
      fence: lease.fence,
      expectedRevision: "1",
      mutationKey: key(),
    };
    await expect(
      service.recordWorkResult(owner, { ...action, disposition: "completed", receiptRefs: [] }),
    ).rejects.toThrow("Missing native receipt");
    await service.releaseWorkClaim(owner, action);
    await expect(
      service.renewWorkClaim(owner, { ...action, mutationKey: key() }),
    ).rejects.toMatchObject({ status: 409 });
    const next = await claim();
    expect(next.fence).toBe(lease.fence + 1);
    await client.db.execute(sql`DELETE FROM users WHERE id=${owner.userId}`);
    const rows = await client.db.execute(
      sql`SELECT * FROM work_coordination WHERE user_id=${owner.userId}`,
    );
    expect(rows.rows).toHaveLength(0);
  });
  it("rechecks revoked grants and holder identity", async () => {
    const actorId = key();
    const connection = key();
    await client.db.insert(accessTokens).values({
      id: actorId,
      userId: owner.userId,
      authorizationConnectionId: connection,
      name: "Worker",
      tokenHash: key(),
      scopes: ["tasks:read", "tasks:write"],
    });
    const agent: Principal = {
      ...owner,
      actorId,
      actorType: "agent",
      authorizationConnectionId: connection,
    };
    const lease = await service.claimWork(agent, {
      work,
      expectedRevision: "1",
      mutationKey: key(),
    });
    const action = {
      work,
      claimId: lease.id,
      fence: lease.fence,
      expectedRevision: "1",
      mutationKey: key(),
    };
    await expect(service.renewWorkClaim(owner, action)).rejects.toMatchObject({ status: 409 });
    await service.cancelWorkClaim(owner, { ...action, mutationKey: key() });
    await expect(
      service.renewWorkClaim(agent, { ...action, mutationKey: key() }),
    ).rejects.toMatchObject({ status: 409 });
    await client.db.execute(sql`UPDATE access_tokens SET revoked_at=now() WHERE id=${actorId}`);
    await expect(service.renewWorkClaim(agent, action)).rejects.toMatchObject({ status: 403 });
  });
  it("checks the fence inside the caller's domain transaction", async () => {
    const lease = await claim();
    const input = {
      work,
      claimId: lease.id,
      fence: lease.fence,
      expectedRevision: "1",
      mutationKey: key(),
    };
    await client.db.transaction(async (tx) => {
      await adapter.admit(tx, owner);
      await service.assertWorkFence(tx, owner, input);
    });
    snapshot = { ...snapshot, revision: "2" };
    await expect(
      client.db.transaction(async (tx) => {
        await adapter.admit(tx, owner);
        await service.assertWorkFence(tx, owner, input);
      }),
    ).rejects.toMatchObject({ status: 409 });
  });
});
