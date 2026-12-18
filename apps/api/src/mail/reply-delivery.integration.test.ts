import { randomUUID } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cancelMailDelivery,
  type MailDeliveryCurrent,
  type MailDeliveryPort,
  type MailDeliveryRecord,
  pickupMailDelivery,
  settleMailDelivery,
} from "./delivery-confirmation.js";
import {
  confirmReplyEnvelope,
  prepareReplyEnvelope,
  type ReplyApprovalPort,
  type ReplyApprovalRecord,
  type ReplyEnvelopeInput,
} from "./reply-envelope.js";

/** Disposable rehearsal storage only: no application migration, registry or live adapter. */
describe.sequential("PostgreSQL reply approval and delivery rehearsal", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  const backends = new Set<number>();
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "reply-delivery-rehearsal" })
      .start();
    pool = new Pool({ connectionString: container.getConnectionUri(), max: 4 });
    await pool.query(`CREATE TABLE rehearsal (
      kind text NOT NULL, owner_id text NOT NULL, id text NOT NULL,
      record jsonb NOT NULL, current jsonb NOT NULL,
      PRIMARY KEY (kind, owner_id, id)
    )`);
  }, 120_000);
  afterAll(async () => {
    await pool?.end();
    await container?.stop();
  });

  async function transaction<R, C, T>(
    kind: string,
    owner: string,
    id: string,
    operation: (record: R | null, current: C | null) => { record: R | null; result: T },
    options: { crash?: boolean; entered?: () => void; backend?: (pid: number) => void } = {},
  ): Promise<T> {
    const client = await pool.connect();
    let destroyed = false;
    try {
      await client.query("BEGIN");
      const pid = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
      const backend = pid.rows[0]?.pid;
      if (!backend) throw new Error("Missing backend identity");
      backends.add(backend);
      options.backend?.(backend);
      options.entered?.();
      const result = await client.query<{ record: R; current: C }>(
        "SELECT record, current FROM rehearsal WHERE kind=$1 AND owner_id=$2 AND id=$3 FOR UPDATE",
        [kind, owner, id],
      );
      const row = result.rows[0];
      const next = operation(row?.record ?? null, row?.current ?? null);
      if (row && next.record !== null)
        await client.query(
          "UPDATE rehearsal SET record=$4 WHERE kind=$1 AND owner_id=$2 AND id=$3",
          [kind, owner, id, JSON.stringify(next.record)],
        );
      if (kind === "approval" && row && next.record) {
        const approved = next.record as ReplyApprovalRecord;
        if (approved.confirmation) {
          const input = row.current as ReplyEnvelopeInput;
          const snapshot = approved.confirmation.snapshot;
          const delivery: MailDeliveryRecord = {
            confirmation: approved.confirmation,
            state: "confirmed",
          };
          const current: MailDeliveryCurrent = {
            now: input.now,
            identity: input.identity,
            parentAccessible: true,
            draft: { ...input.draft, to: snapshot.to, cc: snapshot.cc, bcc: snapshot.bcc },
          };
          await client.query(
            "INSERT INTO rehearsal VALUES ('delivery',$1,$2,$3,$4) ON CONFLICT DO NOTHING",
            [
              approved.ownerId,
              approved.confirmation.id,
              JSON.stringify(delivery),
              JSON.stringify(current),
            ],
          );
        }
      }
      if (options.crash) {
        destroyed = true;
        client.release(true);
        throw new Error("Simulated process loss before commit");
      }
      await client.query("COMMIT");
      return next.result;
    } catch (error) {
      if (!destroyed) await client.query("ROLLBACK");
      throw error;
    } finally {
      if (!destroyed) client.release();
    }
  }

  const deliveryPort = (
    entered?: () => void,
    backend?: (pid: number) => void,
  ): MailDeliveryPort => ({
    transact: (owner, id, operation) =>
      transaction("delivery", owner, id, operation, {
        ...(entered ? { entered } : {}),
        ...(backend ? { backend } : {}),
      }),
  });
  const approvalPort = (crash = false): ReplyApprovalPort => ({
    consume: (owner, id, operation) => transaction("approval", owner, id, operation, { crash }),
  });

  async function fixture() {
    const id = randomUUID(),
      claim = randomUUID();
    const input: ReplyEnvelopeInput = {
      id,
      mode: "reply_all",
      expectedParentRevision: "p1",
      parent: {
        ownerId: "owner",
        accountId: "account",
        messageId: "parent",
        threadId: "thread",
        revision: "p1",
        from: "sender@example.com",
        to: ["me@example.com", "friend@example.com"],
        cc: [],
        replyTo: { state: "absent", addresses: [] },
      },
      identity: {
        state: "verified",
        ownerId: "owner",
        accountId: "account",
        aliasId: "alias",
        aliasRevision: "a1",
        address: "me@example.com",
        authorityRevision: "g1",
        sendingSupported: true,
      },
      own: { ownerId: "owner", state: "verified", revision: "o1", addresses: ["me@example.com"] },
      draft: {
        ownerId: "owner",
        accountId: "account",
        draftId: "draft",
        revision: "d1",
        aliasId: "alias",
        aliasRevision: "a1",
        parent: { messageId: "parent", threadId: "thread" },
        to: [],
        cc: [],
        bcc: [],
        subject: "Reply",
        bodyText: "Reviewed",
        bodyHtml: null,
        files: [],
      },
      now: 100,
      timing: { kind: "immediate" },
      expiresAt: 200,
    };
    const review = prepareReplyEnvelope(input);
    if (review.state !== "review") throw new Error("Missing review");
    const record: ReplyApprovalRecord = {
      claimId: claim,
      ownerId: "owner",
      sessionId: "session",
      reviewHash: review.reviewHash,
      consumed: false,
    };
    await pool.query("INSERT INTO rehearsal VALUES ('approval',$1,$2,$3,$4)", [
      "owner",
      claim,
      JSON.stringify(record),
      JSON.stringify(input),
    ]);
    const confirm = (crash = false) =>
      confirmReplyEnvelope(approvalPort(crash), {
        principal: { kind: "human_session", ownerId: "owner", sessionId: "session" },
        claimId: claim,
      });
    async function approve() {
      const result = await confirm();
      if (result.state !== "confirmed") throw new Error("Approval unavailable");
      const persisted = await pool.query<{ current: MailDeliveryCurrent }>(
        "SELECT current FROM rehearsal WHERE kind='delivery' AND owner_id='owner' AND id=$1",
        [id],
      );
      const current = persisted.rows[0]?.current;
      if (!current) throw new Error("Approved delivery was not atomically retained");
      return current;
    }

    const pick = (port = deliveryPort()) =>
      pickupMailDelivery(port, { ownerId: "owner", confirmationId: id, claimId: "pickup" });
    return { id, claim, confirm, approve, pick };
  }

  it("serializes simultaneous human confirmations and rolls back a crashed consume", async () => {
    const f = await fixture();
    const outcomes = await Promise.all([f.confirm(), f.confirm()]);
    expect(outcomes.map((result) => result.state).sort()).toEqual(["confirmed", "unavailable"]);
    const crashed = await fixture();
    await expect(crashed.confirm(true)).rejects.toThrow("process loss");
    const count = async () =>
      (await pool.query("SELECT id FROM rehearsal WHERE kind='delivery' AND id=$1", [crashed.id]))
        .rowCount;
    expect(await count()).toBe(0);
    const rolledBack = await pool.query(
      "SELECT record FROM rehearsal WHERE kind='approval' AND id=$1",
      [crashed.claim],
    );
    expect(rolledBack.rows[0]?.record).toMatchObject({ consumed: false });

    const recovered = await crashed.confirm();
    expect(recovered.state).toBe("confirmed");
    expect(await count()).toBe(1);
    expect(await crashed.confirm()).toEqual({ state: "unavailable" });
    expect(backends.size).toBeGreaterThanOrEqual(2);
  });

  it("serializes pickup against cancellation from separate connections", async () => {
    const f = await fixture();
    await f.approve();
    const raceBackends = new Set<number>();
    const racePort = () => deliveryPort(undefined, (pid) => raceBackends.add(pid));
    const [picked, cancelled] = await Promise.all([
      f.pick(racePort()),
      cancelMailDelivery(racePort(), "owner", f.id),
    ]);
    expect(raceBackends.size).toBe(2);
    expect(Number(picked.state === "submitted") + Number(cancelled.state === "cancelled")).toBe(1);
    expect(await f.pick()).toEqual({ state: "unavailable" });
    expect(await cancelMailDelivery(deliveryPort(), "owner", f.id)).toEqual({
      state: "unavailable",
    });
  });

  it("retains submitted work across restart and reconciles one exact late receipt without resubmission", async () => {
    const f = await fixture();
    await f.approve();
    const providerSubmissions: string[] = [];
    const attempt = async (port: MailDeliveryPort) => {
      const picked = await f.pick(port);
      if (picked.state === "submitted") providerSubmissions.push("provider-receipt");
      return picked;
    };
    expect((await attempt(deliveryPort())).state).toBe("submitted");
    // This adapter instance is replaced after one simulated provider submission.
    const restarted = deliveryPort();
    expect(await attempt(restarted)).toEqual({ state: "unavailable" });
    const receipt = { ownerId: "owner", confirmationId: f.id, claimId: "pickup" };
    expect(await settleMailDelivery(restarted, { ...receipt, receipt: { state: "unknown" } })).toBe(
      true,
    );
    expect(
      await settleMailDelivery(restarted, {
        ...receipt,
        claimId: "other",
        receipt: { state: "accepted", providerReceipt: "wrong" },
      }),
    ).toBe(false);
    expect(
      await settleMailDelivery(restarted, {
        ...receipt,
        receipt: { state: "accepted", providerReceipt: "provider-receipt" },
      }),
    ).toBe(true);
    expect(
      await settleMailDelivery(restarted, {
        ...receipt,
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(false);
    expect(await attempt(deliveryPort())).toEqual({ state: "unavailable" });
    expect(providerSubmissions).toHaveLength(1);
    const persisted = await pool.query(
      "SELECT record FROM rehearsal WHERE kind='delivery' AND owner_id='owner' AND id=$1",
      [f.id],
    );
    expect(persisted.rows[0]?.record).toMatchObject({
      state: "accepted",
      providerReceipt: "provider-receipt",
    });
  });

  it("reads revocation committed under a competing row lock before pickup", async () => {
    const f = await fixture();
    const current = await f.approve();
    const locker = await pool.connect();
    let committed = false;
    try {
      await locker.query("BEGIN");
      await locker.query(
        "SELECT record FROM rehearsal WHERE kind='delivery' AND owner_id='owner' AND id=$1 FOR UPDATE",
        [f.id],
      );
      let entered = () => {};
      const requested = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const pickup = f.pick(deliveryPort(entered));
      await requested;
      await locker.query(
        "UPDATE rehearsal SET current=$2 WHERE kind='delivery' AND owner_id='owner' AND id=$1",
        [f.id, JSON.stringify({ ...current, identity: { state: "revoked" } })],
      );
      await locker.query("COMMIT");
      committed = true;
      expect(await pickup).toEqual({ state: "held", reason: "revoked" });
      expect(await f.pick()).toEqual({ state: "unavailable" });
    } finally {
      if (!committed) await locker.query("ROLLBACK");
      locker.release();
    }
  });
});
