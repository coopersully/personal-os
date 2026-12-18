import { attentionItems, type Database, financePersonFacts } from "@personal-os/database";
import {
  type FinancePersonFactId,
  financePersonFactIds,
  formatFinancePersonFactAmount,
  type MaterialSourceReference,
} from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";

/** Attention rows for owner-only Finance facts carry this related type and no related id. */
export const financePersonFactRelatedType = "finance_person_fact";

const copy: Record<FinancePersonFactId, { title: string; summary: string }> = {
  commitments: {
    title: "Tell nohmi which bills and commitments to set money aside for",
    summary:
      "Finance upkeep finished everything else, but it can't work out what's safe to spend until it knows the commitments you're holding money for.",
  },
  protection_policy: {
    title: "Tell nohmi how much cash to keep protected",
    summary:
      "Finance upkeep finished everything else, but it can't work out what's safe to spend until it knows the floor you want left untouched.",
  },
};

/** Copy while upkeep is using nohmi's estimate: confirm or correct, never a blocker. */
function inferredCopy(
  fact: FinancePersonFactId,
  amountCents: number,
  basis: string,
): { title: string; summary: string } {
  const amount = formatFinancePersonFactAmount(amountCents);
  return fact === "commitments"
    ? {
        title: "Confirm what nohmi holds for upcoming bills",
        summary: `nohmi is setting aside ${amount} for bills and commitments before your next payday. ${basis} Confirm it or tell nohmi the right amount.`,
      }
    : {
        title: "Confirm how much cash nohmi keeps protected",
        summary: `nohmi is keeping ${amount} protected. ${basis} Confirm it or tell nohmi the floor you want.`,
      };
}

function sourceFor(fact: FinancePersonFactId): MaterialSourceReference {
  return {
    accountId: null,
    provider: "local",
    remoteId: `${financePersonFactRelatedType}:${fact}`,
    revision: null,
    sourceType: "local",
  };
}

export type FinancePersonFactQuestionResult = {
  /** Facts still missing when the questions were reconciled, in fact order. */
  missing: FinancePersonFactId[];
  /** Facts only inferred when the questions were reconciled, in fact order. */
  inferred: FinancePersonFactId[];
  /** Open question ids, one per missing fact, in fact order. */
  questionIds: string[];
  /** Open question ids for facts upkeep is using as nohmi's estimate, in fact order. */
  inferredQuestionIds: string[];
  created: number;
  reused: number;
  resolved: number;
};

/**
 * Keeps exactly one open Finance question per owner-only fact that is missing or only inferred.
 * Repeated upkeep runs reuse the open question (refreshing its copy) instead of adding another,
 * and a fact the person or an agent has set resolves its question. `missing` is the caller's
 * view; a fact with a stored row when the questions reconcile is never treated as missing.
 * Serialized per owner so two overlapping runs cannot both insert.
 */
export function createFinancePersonFactQuestions({ db, now }: { db: Database; now: () => Date }) {
  return {
    async raise(
      userId: string,
      missing: readonly FinancePersonFactId[],
    ): Promise<FinancePersonFactQuestionResult> {
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-person-facts:${userId}`}, 0))`,
        );
        const open = await tx
          .select({
            id: attentionItems.id,
            source: attentionItems.source,
            summary: attentionItems.summary,
            title: attentionItems.title,
          })
          .from(attentionItems)
          .where(
            and(
              eq(attentionItems.userId, userId),
              eq(attentionItems.domain, "finances"),
              eq(attentionItems.relatedEntityType, financePersonFactRelatedType),
              eq(attentionItems.status, "open"),
            ),
          )
          .orderBy(attentionItems.createdAt, attentionItems.id);
        // Reconcile against the fact rows as they are now, not the caller's possibly stale view:
        // a fact set after the caller looked is no longer missing, so its question stays resolved.
        const factRows = await tx
          .select()
          .from(financePersonFacts)
          .where(eq(financePersonFacts.userId, userId));
        const stillMissing = financePersonFactIds.filter(
          (fact) => missing.includes(fact) && !factRows.some((row) => row.fact === fact),
        );
        // A fact that is only inferred keeps its question open so the person can confirm or
        // correct nohmi's estimate; it never blocks upkeep.
        const inferred = new Map(
          factRows
            .filter((row) => row.source === "inferred")
            .map((row) => [row.fact, inferredCopy(row.fact, row.amountCents, row.basis)]),
        );
        const wanted = financePersonFactIds.filter(
          (fact) => stillMissing.includes(fact) || inferred.has(fact),
        );
        const byRemoteId = new Map<string, string>();
        const stale: string[] = [];
        for (const row of open) {
          const remoteId = row.source?.remoteId ?? "";
          const isWanted = wanted.some((fact) => sourceFor(fact).remoteId === remoteId);
          if (!isWanted || byRemoteId.has(remoteId)) stale.push(row.id);
          else byRemoteId.set(remoteId, row.id);
        }
        if (stale.length > 0)
          await tx
            .update(attentionItems)
            .set({
              status: "resolved",
              updatedAt: now(),
              version: sql`${attentionItems.version} + 1`,
            })
            .where(and(eq(attentionItems.userId, userId), inArray(attentionItems.id, stale)));
        const questionIds: string[] = [];
        const inferredQuestionIds: string[] = [];
        let created = 0;
        for (const fact of wanted) {
          const source = sourceFor(fact);
          const text = inferred.get(fact) ?? copy[fact];
          const existing = byRemoteId.get(source.remoteId ?? "");
          let id = existing;
          if (existing) {
            const current = open.find((row) => row.id === existing);
            if (current && (current.title !== text.title || current.summary !== text.summary))
              await tx
                .update(attentionItems)
                .set({
                  summary: text.summary,
                  title: text.title,
                  updatedAt: now(),
                  version: sql`${attentionItems.version} + 1`,
                })
                .where(and(eq(attentionItems.userId, userId), eq(attentionItems.id, existing)));
          } else {
            const [row] = await tx
              .insert(attentionItems)
              .values({
                domain: "finances",
                importance: "normal",
                kind: "follow_up",
                relatedEntityType: financePersonFactRelatedType,
                source,
                status: "open",
                summary: text.summary,
                title: text.title,
                userId,
              })
              .returning({ id: attentionItems.id });
            if (!row) throw new Error("The Finance question could not be saved.");
            id = row.id;
            created += 1;
          }
          if (inferred.has(fact)) inferredQuestionIds.push(id as string);
          else questionIds.push(id as string);
        }
        return {
          created,
          inferred: financePersonFactIds.filter((fact) => inferred.has(fact)),
          inferredQuestionIds,
          missing: stillMissing,
          questionIds,
          resolved: stale.length,
          reused: wanted.length - created,
        };
      });
    },

    /** The open question for each fact, if any. */
    async openQuestionIds(userId: string): Promise<Partial<Record<FinancePersonFactId, string>>> {
      const rows = await db
        .select({ id: attentionItems.id, source: attentionItems.source })
        .from(attentionItems)
        .where(
          and(
            eq(attentionItems.userId, userId),
            eq(attentionItems.domain, "finances"),
            eq(attentionItems.relatedEntityType, financePersonFactRelatedType),
            eq(attentionItems.status, "open"),
          ),
        )
        .orderBy(attentionItems.createdAt, attentionItems.id);
      const result: Partial<Record<FinancePersonFactId, string>> = {};
      for (const fact of financePersonFactIds) {
        const row = rows.find((item) => item.source?.remoteId === sourceFor(fact).remoteId);
        if (row) result[fact] = row.id;
      }
      return result;
    },
  };
}

export type FinancePersonFactQuestions = ReturnType<typeof createFinancePersonFactQuestions>;
