import { createHash, randomUUID } from "node:crypto";
import { accessTokens, auditEvents, type Database } from "@personal-os/database";
import {
  claimWorkInputSchema,
  recordWorkResultSchema,
  type WorkClaim,
  type WorkRef,
  type WorkResult,
  workClaimActionSchema,
} from "@personal-os/domain";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { createWorkAdapterRegistry, type WorkAdapter, type WorkTransaction } from "./adapters.js";

type Row = { claim: WorkClaim | null; fence: number; result: WorkResult | null };
type Action = z.infer<typeof workClaimActionSchema>;
const conflict = () => new AppError("conflict", "Work changed or its claim is no longer active.");

export function createWorkClaimService({
  db,
  adapters,
  now = () => new Date(),
}: {
  db: Database;
  adapters: readonly WorkAdapter[];
  now?: () => Date;
}) {
  const adapterFor = createWorkAdapterRegistry(adapters);
  async function authorize(tx: WorkTransaction, principal: Principal, adapter: WorkAdapter) {
    if (!principal.scopes.has(adapter.readScope) || !principal.scopes.has(adapter.writeScope))
      throw new AppError("forbidden", "Work requires current workspace read and write access.");
    if (principal.actorType === "agent") {
      const [token] = await tx
        .select()
        .from(accessTokens)
        .where(
          and(
            eq(accessTokens.id, principal.actorId),
            eq(accessTokens.userId, principal.userId),
            isNull(accessTokens.revokedAt),
            or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, now())),
          ),
        )
        .for("share");
      if (
        !token ||
        token.authorizationConnectionId !== principal.authorizationConnectionId ||
        !token.scopes.includes(adapter.readScope) ||
        !token.scopes.includes(adapter.writeScope)
      )
        throw new AppError("forbidden", "The work holder's grant is no longer active.");
    }
    await adapter.authorize(tx, principal);
  }
  async function lock(tx: WorkTransaction, principal: Principal, work: WorkRef): Promise<Row> {
    await tx.execute(sql`INSERT INTO work_coordination (user_id, domain, kind, native_id)
      VALUES (${principal.userId}, ${work.domain}, ${work.kind}, ${work.id}) ON CONFLICT DO NOTHING`);
    const result = await tx.execute(sql`SELECT claim, fence, result FROM work_coordination
      WHERE user_id=${principal.userId} AND domain=${work.domain} AND kind=${work.kind} AND native_id=${work.id} FOR UPDATE`);
    const row = result.rows[0] as Row;
    return { ...row, fence: Number(row.fence) };
  }
  async function save(tx: WorkTransaction, principal: Principal, work: WorkRef, row: Row) {
    await tx.execute(sql`UPDATE work_coordination SET claim=${JSON.stringify(row.claim)}::jsonb,
      fence=${row.fence}, result=${JSON.stringify(row.result)}::jsonb WHERE user_id=${principal.userId}
      AND domain=${work.domain} AND kind=${work.kind} AND native_id=${work.id}`);
  }
  async function current(
    tx: WorkTransaction,
    principal: Principal,
    work: WorkRef,
    revision: string,
  ) {
    const snapshot = await adapterFor(work).inspect(principal, work, tx);
    if (
      snapshot.ref.domain !== work.domain ||
      snapshot.ref.kind !== work.kind ||
      snapshot.ref.id !== work.id ||
      snapshot.revision !== revision
    )
      throw conflict();
    return snapshot;
  }
  function live(row: Row, principal: Principal, input: Omit<Action, "mutationKey">) {
    const claim = row.claim;
    if (
      !claim ||
      claim.id !== input.claimId ||
      claim.fence !== input.fence ||
      claim.work.revision !== input.expectedRevision ||
      new Date(claim.expiresAt) <= now() ||
      claim.holder.actorId !== principal.actorId ||
      claim.holder.actorType !== principal.actorType ||
      claim.holder.authorizationConnectionId !== (principal.authorizationConnectionId ?? null)
    )
      throw conflict();
    return claim;
  }
  async function mutate<T>(
    principal: Principal,
    operation: string,
    input: Action | z.infer<typeof claimWorkInputSchema>,
    apply: (tx: WorkTransaction, row: Row) => Promise<T>,
  ): Promise<T> {
    const adapter = adapterFor(input.work);
    return db.transaction(async (tx) => {
      await adapter.admit(tx, principal);
      await authorize(tx, principal, adapter);
      // Owner/mutation serialization also covers keys reused for different work references.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${principal.userId}:${input.mutationKey}`}, 0))`,
      );
      const digest = createHash("sha256")
        .update(
          JSON.stringify({
            operation,
            actorId: principal.actorId,
            actorType: principal.actorType,
            connection: principal.authorizationConnectionId ?? null,
            input,
          }),
        )
        .digest("hex");
      const prior = await tx.execute(sql`SELECT request_hash, response FROM work_claim_mutations
        WHERE user_id=${principal.userId} AND mutation_key=${input.mutationKey}`);
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== digest) throw conflict();
        return prior.rows[0].response as T;
      }
      const row = await lock(tx, principal, input.work);
      const result = await apply(tx, row);
      await save(tx, principal, input.work, row);
      await tx.insert(auditEvents).values({
        userId: principal.userId,
        actorId: principal.actorId,
        actorType: principal.actorType,
        requestId: input.mutationKey,
        action: `work.${operation}`,
        entityType: "work_coordination",
        entityId: input.work.id,
        after: { domain: input.work.domain, kind: input.work.kind, fence: row.fence },
      });
      await tx.execute(sql`INSERT INTO work_claim_mutations (user_id, mutation_key, request_hash, response)
        VALUES (${principal.userId}, ${input.mutationKey}, ${digest}, ${JSON.stringify(result)}::jsonb)`);
      return result;
    });
  }
  return {
    claimWork(principal: Principal, raw: z.input<typeof claimWorkInputSchema>): Promise<WorkClaim> {
      const input = claimWorkInputSchema.parse(raw);
      return mutate(principal, "claim", input, async (tx, row) => {
        const snapshot = await current(tx, principal, input.work, input.expectedRevision);
        if (
          snapshot.state === "completed" ||
          snapshot.state === "uncertain" ||
          (row.result?.disposition === "completed" &&
            row.result.work.revision === snapshot.revision) ||
          (row.claim && new Date(row.claim.expiresAt) > now())
        )
          throw conflict();
        if (row.fence >= Number.MAX_SAFE_INTEGER) throw conflict();
        const claim: WorkClaim = {
          id: randomUUID(),
          work: { ref: input.work, revision: snapshot.revision },
          fence: row.fence + 1,
          expiresAt: new Date(now().getTime() + 300_000).toISOString(),
          holder: {
            actorId: principal.actorId,
            actorType: principal.actorType,
            authorizationConnectionId: principal.authorizationConnectionId ?? null,
          },
        };
        row.claim = claim;
        row.fence = claim.fence;
        return claim;
      });
    },
    renewWorkClaim(
      principal: Principal,
      raw: z.input<typeof workClaimActionSchema>,
    ): Promise<WorkClaim> {
      const input = workClaimActionSchema.parse(raw);
      return mutate(principal, "renew", input, async (tx, row) => {
        const claim = live(row, principal, input);
        await current(tx, principal, input.work, input.expectedRevision);
        row.claim = { ...claim, expiresAt: new Date(now().getTime() + 300_000).toISOString() };
        return row.claim;
      });
    },
    releaseWorkClaim(principal: Principal, raw: z.input<typeof workClaimActionSchema>) {
      const input = workClaimActionSchema.parse(raw);
      return mutate(principal, "release", input, async (tx, row) => {
        live(row, principal, input);
        await current(tx, principal, input.work, input.expectedRevision);
        row.claim = null;
        return { released: true };
      });
    },
    cancelWorkClaim(principal: Principal, raw: z.input<typeof workClaimActionSchema>) {
      const input = workClaimActionSchema.parse(raw);
      if (principal.actorType !== "user")
        throw new AppError("forbidden", "Only the owner can cancel another holder's claim.");
      return mutate(principal, "cancel", input, async (tx, row) => {
        if (
          !row.claim ||
          row.claim.id !== input.claimId ||
          row.claim.fence !== input.fence ||
          row.claim.work.revision !== input.expectedRevision
        )
          throw conflict();
        await current(tx, principal, input.work, input.expectedRevision);
        row.claim = null;
        return { cancelled: true };
      });
    },
    recordWorkResult(
      principal: Principal,
      raw: z.input<typeof recordWorkResultSchema>,
    ): Promise<WorkResult> {
      const input = recordWorkResultSchema.parse(raw);
      return mutate(principal, "result", input, async (tx, row) => {
        live(row, principal, input);
        await current(tx, principal, input.work, input.expectedRevision);
        const result = await adapterFor(input.work).validateDisposition(tx, principal, {
          work: { ref: input.work, revision: input.expectedRevision },
          disposition: input.disposition,
          receiptRefs: input.receiptRefs,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
        });
        row.result = result;
        row.claim = null;
        return result;
      });
    },
    /** Caller must first hold the existing domain admission lock. Never opens another transaction. */
    async assertWorkFence(
      tx: WorkTransaction,
      principal: Principal,
      raw: z.input<typeof workClaimActionSchema>,
    ) {
      const input = workClaimActionSchema.parse(raw);
      const adapter = adapterFor(input.work);
      await authorize(tx, principal, adapter);
      const row = await lock(tx, principal, input.work);
      live(row, principal, input);
      await current(tx, principal, input.work, input.expectedRevision);
    },
  };
}
