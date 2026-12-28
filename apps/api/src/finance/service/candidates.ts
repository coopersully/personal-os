import {
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeTransactions,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type FinanceMaintenanceCandidateItemDraft,
  financeMaintenanceCandidateItemPageSchema,
  financeMaintenanceCandidateItemProjectionSchema,
  financeMaintenanceCandidateSchema,
} from "@personal-os/domain";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { sha256, sha256Json } from "../../digest.js";
import { AppError } from "../../errors.js";
import { guardFinanceExecutionTransaction } from "../execution-owner-guard.js";
import type { FinanceCandidateProjection } from "./candidate-projection.js";
import {
  decodeCandidateItemCursor,
  encodeCandidateItemCursor,
  financeCandidateRevision,
  normalizeCandidateDraft,
  type Options,
} from "./support.js";

/** Prepared upkeep runs. */
export function createFinanceCandidates(
  options: Options,
  { candidateProjection }: { candidateProjection: FinanceCandidateProjection },
) {
  const { db, now } = options;
  const { maintenanceCandidateSnapshot } = candidateProjection;

  return {
    async beginMaintenanceCandidatePreparation(input: { runId: string; userId: string }) {
      return db.transaction(async (tx) => {
        await tx.execute(sql`set transaction isolation level repeatable read`);
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id, scope: workspaceMaintenanceRuns.scope })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [existing] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              sql`${financeMaintenanceCandidates.state} <> 'superseded'`,
            ),
          )
          .for("update")
          .limit(1);
        if (existing) {
          if (existing.state !== "preparing") {
            throw new AppError(
              "conflict",
              "The Finance maintenance candidate is no longer preparing.",
            );
          }
          return {
            candidateId: existing.id,
            complete:
              Object.hasOwn(existing.preparationCheckpoint as object, "lastCursor") &&
              (existing.preparationCheckpoint as { nextCursor?: unknown }).nextCursor === null,
            cursor: existing.preparationCursor,
            nextOrdinal: existing.nextOrdinal,
          };
        }
        const [created] = await tx
          .insert(financeMaintenanceCandidates)
          .values({
            discoveryRevision: null,
            nextOrdinal: 0,
            preparationCheckpoint: {},
            preparationCursor: null,
            projection: {
              budgetVariance: null,
              grossCashSpending: 0,
              personalSpending: 0,
              questions: 0,
              reimbursementsOutstanding: 0,
            },
            revision: financeCandidateRevision([]),
            runId: input.runId,
            state: "preparing",
            userId: input.userId,
          })
          .returning();
        if (!created) throw new Error("The Finance maintenance candidate could not be created.");
        return { candidateId: created.id, complete: false, cursor: null, nextOrdinal: 0 };
      });
    },
    async appendMaintenanceCandidatePage(input: {
      cursor: string | null;
      discoveryRevision: string;
      items: FinanceMaintenanceCandidateItemDraft[];
      nextCursor: string | null;
      runId: string;
      userId: string;
    }) {
      const items = input.items.map(normalizeCandidateDraft);
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [candidate] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              eq(financeMaintenanceCandidates.state, "preparing"),
            ),
          )
          .for("update")
          .limit(1);
        if (!candidate)
          throw new AppError("conflict", "The Finance maintenance candidate is not preparing.");
        const checkpoint = candidate.preparationCheckpoint as {
          lastCursor?: string | null;
          nextCursor?: string | null;
          pageRevision?: string;
          startOrdinal?: number;
        };
        if (candidate.preparationCursor !== input.cursor) {
          if (
            checkpoint.lastCursor === input.cursor &&
            checkpoint.nextCursor === input.nextCursor &&
            checkpoint.pageRevision === input.discoveryRevision
          ) {
            return {
              candidateId: candidate.id,
              nextOrdinal: candidate.nextOrdinal,
              status: "replayed" as const,
            };
          }
          await tx
            .update(financeMaintenanceCandidates)
            .set({ state: "superseded", updatedAt: now() })
            .where(eq(financeMaintenanceCandidates.id, candidate.id));
          return {
            candidateId: candidate.id,
            nextOrdinal: candidate.nextOrdinal,
            status: "superseded" as const,
          };
        }
        const startOrdinal = candidate.nextOrdinal;
        if (items.length) {
          await tx.insert(financeMaintenanceCandidateItems).values(
            items.map(({ assumptions, ...item }, offset) => ({
              ...item,
              candidateId: candidate.id,
              ordinal: startOrdinal + offset,
              privatePayload: { ...item.privatePayload, assumptions },
            })),
          );
        }
        const nextOrdinal = startOrdinal + items.length;
        await tx
          .update(financeMaintenanceCandidates)
          .set({
            discoveryRevision: `sha256:${sha256(`${candidate.discoveryRevision ?? ""}:${input.discoveryRevision}`)}`,
            nextOrdinal,
            preparationCheckpoint: {
              lastCursor: input.cursor,
              nextCursor: input.nextCursor,
              pageRevision: input.discoveryRevision,
              startOrdinal,
            },
            preparationCursor: input.nextCursor,
            updatedAt: now(),
          })
          .where(eq(financeMaintenanceCandidates.id, candidate.id));
        return { candidateId: candidate.id, nextOrdinal, status: "appended" as const };
      });
    },
    async finalizeMaintenanceCandidatePreparation(input: { runId: string; userId: string }) {
      return db.transaction(async (tx) => {
        await tx.execute(sql`set transaction isolation level repeatable read`);
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id, scope: workspaceMaintenanceRuns.scope })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [candidate] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              eq(financeMaintenanceCandidates.state, "preparing"),
            ),
          )
          .for("update")
          .limit(1);
        if (!candidate)
          throw new AppError("conflict", "The Finance maintenance candidate is not preparing.");
        if (candidate.preparationCursor !== null)
          throw new AppError(
            "conflict",
            "The Finance maintenance candidate still has another page.",
          );
        const items = await tx
          .select({
            actionKind: financeMaintenanceCandidateItems.actionKind,
            disposition: financeMaintenanceCandidateItems.disposition,
            expectedRevision: financeMaintenanceCandidateItems.expectedRevision,
            fingerprint: financeMaintenanceCandidateItems.fingerprint,
            ordinal: financeMaintenanceCandidateItems.ordinal,
            privatePayload: financeMaintenanceCandidateItems.privatePayload,
            safeChanges: financeMaintenanceCandidateItems.safeChanges,
          })
          .from(financeMaintenanceCandidateItems)
          .where(eq(financeMaintenanceCandidateItems.candidateId, candidate.id))
          .orderBy(asc(financeMaintenanceCandidateItems.ordinal))
          .for("update");
        if (items.length !== candidate.nextOrdinal)
          throw new AppError("conflict", "The Finance maintenance candidate page ordinal changed.");
        const overlay = await maintenanceCandidateSnapshot(
          input.userId,
          run.scope,
          items,
          candidate.discoveryRevision,
          tx,
        );
        const [ready] = await tx
          .update(financeMaintenanceCandidates)
          .set({
            preparationCheckpoint: { finalized: true, nextOrdinal: candidate.nextOrdinal },
            projection: overlay.projection,
            revision: overlay.revision,
            state: "ready_for_challenge",
            updatedAt: now(),
          })
          .where(eq(financeMaintenanceCandidates.id, candidate.id))
          .returning();
        if (!ready) throw new Error("The Finance maintenance candidate could not be finalized.");
        return {
          candidateId: ready.id,
          fingerprints: items.map((item) => item.fingerprint),
          prepared: items.filter((item) => item.disposition === "prepared").length,
          questions: items.filter((item) => item.disposition === "question").length,
          revision: ready.revision,
        };
      });
    },
    maintenanceCandidateSnapshot,
    async prepareMaintenanceCandidate(input: {
      items: FinanceMaintenanceCandidateItemDraft[];
      runId: string;
      userId: string;
    }) {
      const items = input.items.map(normalizeCandidateDraft);
      const revision = `sha256:${sha256Json(
        items.map((item) => [
          item.actionKind,
          item.disposition,
          item.expectedRevision,
          item.fingerprint,
        ]),
      )}`;
      return db.transaction(async (tx) => {
        const [run] = await tx
          .select({ id: workspaceMaintenanceRuns.id })
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.userId, input.userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        if (!run) throw new AppError("not_found", "The Finance maintenance run is not available.");
        const [existing] = await tx
          .select()
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              sql`${financeMaintenanceCandidates.state} <> 'superseded'`,
            ),
          )
          .for("update")
          .limit(1);
        if (existing) {
          const stored = await tx
            .select({
              disposition: financeMaintenanceCandidateItems.disposition,
              fingerprint: financeMaintenanceCandidateItems.fingerprint,
            })
            .from(financeMaintenanceCandidateItems)
            .where(eq(financeMaintenanceCandidateItems.candidateId, existing.id))
            .orderBy(financeMaintenanceCandidateItems.ordinal)
            .for("update");
          const fingerprints = stored.map((item) => item.fingerprint);
          if (
            fingerprints.length === items.length &&
            fingerprints.every((fingerprint, index) => fingerprint === items[index]?.fingerprint)
          ) {
            return {
              candidateId: existing.id,
              fingerprints,
              prepared: stored.filter((item) => item.disposition === "prepared").length,
              questions: stored.filter((item) => item.disposition === "question").length,
              revision: existing.revision,
            };
          }
          await tx
            .update(financeMaintenanceCandidates)
            .set({ state: "superseded", updatedAt: now() })
            .where(eq(financeMaintenanceCandidates.id, existing.id));
        }
        const expenses = await tx
          .select({ amount: financeTransactions.amount })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, input.userId),
              eq(financeTransactions.direction, "expense"),
              eq(financeTransactions.pending, false),
            ),
          );
        const grossCashSpending = expenses.reduce((sum, row) => sum + row.amount / 100, 0);
        const [candidate] = await tx
          .insert(financeMaintenanceCandidates)
          .values({
            projection: {
              budgetVariance: null,
              grossCashSpending,
              personalSpending: grossCashSpending,
              questions: items.filter((item) => item.disposition === "question").length,
              reimbursementsOutstanding: 0,
            },
            revision,
            runId: input.runId,
            state: "preparing",
            userId: input.userId,
          })
          .returning();
        if (!candidate) throw new Error("The Finance maintenance candidate could not be saved.");
        if (items.length) {
          await tx.insert(financeMaintenanceCandidateItems).values(
            items.map(({ assumptions, ...item }, ordinal) => ({
              ...item,
              candidateId: candidate.id,
              ordinal,
              privatePayload: { ...item.privatePayload, assumptions },
            })),
          );
        }
        const [ready] = await tx
          .update(financeMaintenanceCandidates)
          .set({ state: "ready_for_challenge", updatedAt: now() })
          .where(eq(financeMaintenanceCandidates.id, candidate.id))
          .returning();
        if (!ready) throw new Error("The Finance maintenance candidate could not be finalized.");
        return {
          candidateId: ready.id,
          fingerprints: items.map((item) => item.fingerprint),
          prepared: items.filter((item) => item.disposition === "prepared").length,
          questions: items.filter((item) => item.disposition === "question").length,
          revision: ready.revision,
        };
      });
    },
    async getMaintenanceCandidate(userId: string, candidateId: string, includePreparing = false) {
      const [candidate] = await db
        .select()
        .from(financeMaintenanceCandidates)
        .where(
          and(
            eq(financeMaintenanceCandidates.id, candidateId),
            eq(financeMaintenanceCandidates.userId, userId),
            includePreparing
              ? undefined
              : sql`${financeMaintenanceCandidates.state} <> 'preparing'`,
          ),
        )
        .limit(1);
      if (!candidate)
        throw new AppError("not_found", "The Finance maintenance candidate is not available.");
      return financeMaintenanceCandidateSchema.parse({
        createdAt: candidate.createdAt.toISOString(),
        id: candidate.id,
        projection: candidate.projection,
        revision: candidate.revision,
        runId: candidate.runId,
        state: candidate.state,
        updatedAt: candidate.updatedAt.toISOString(),
        userId: candidate.userId,
      });
    },
    async listMaintenanceCandidateItems(
      userId: string,
      candidateId: string,
      cursor?: string,
      limit = 50,
      includePreparing = false,
    ) {
      const [candidate] = await db
        .select({ id: financeMaintenanceCandidates.id })
        .from(financeMaintenanceCandidates)
        .where(
          and(
            eq(financeMaintenanceCandidates.id, candidateId),
            eq(financeMaintenanceCandidates.userId, userId),
            includePreparing
              ? undefined
              : sql`${financeMaintenanceCandidates.state} <> 'preparing'`,
          ),
        )
        .limit(1);
      if (!candidate)
        throw new AppError("not_found", "The Finance maintenance candidate is not available.");
      const afterOrdinal = cursor ? decodeCandidateItemCursor(cursor) : -1;
      const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
      const rows = await db
        .select({
          actionKind: financeMaintenanceCandidateItems.actionKind,
          candidateId: financeMaintenanceCandidateItems.candidateId,
          createdAt: financeMaintenanceCandidateItems.createdAt,
          disposition: financeMaintenanceCandidateItems.disposition,
          evidence: financeMaintenanceCandidateItems.evidence,
          expectedRevision: financeMaintenanceCandidateItems.expectedRevision,
          fingerprint: financeMaintenanceCandidateItems.fingerprint,
          id: financeMaintenanceCandidateItems.id,
          ordinal: financeMaintenanceCandidateItems.ordinal,
          safeChanges: financeMaintenanceCandidateItems.safeChanges,
          sourceRefs: financeMaintenanceCandidateItems.sourceRefs,
          updatedAt: financeMaintenanceCandidateItems.updatedAt,
        })
        .from(financeMaintenanceCandidateItems)
        .where(
          and(
            eq(financeMaintenanceCandidateItems.candidateId, candidateId),
            gt(financeMaintenanceCandidateItems.ordinal, afterOrdinal),
          ),
        )
        .orderBy(asc(financeMaintenanceCandidateItems.ordinal))
        .limit(boundedLimit + 1);
      const hasMore = rows.length > boundedLimit;
      const items = rows.slice(0, boundedLimit).map((item) =>
        financeMaintenanceCandidateItemProjectionSchema.parse({
          ...item,
          createdAt: item.createdAt.toISOString(),
          updatedAt: item.updatedAt.toISOString(),
        }),
      );
      const finalItem = items.at(-1);
      return financeMaintenanceCandidateItemPageSchema.parse({
        items,
        nextCursor: hasMore && finalItem ? encodeCandidateItemCursor(finalItem.ordinal) : null,
      });
    },
  };
}

export type FinanceCandidates = ReturnType<typeof createFinanceCandidates>;
