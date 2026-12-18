import { attentionItems, type Database } from "@personal-os/database";
import type { FinancePersonFactId, MaterialSourceReference } from "@personal-os/domain";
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
  /** Open question ids, one per missing fact, in fact order. */
  questionIds: string[];
  created: number;
  reused: number;
  resolved: number;
};

/**
 * Keeps exactly one open Finance question per missing owner-only fact. Repeated upkeep runs reuse
 * the open question instead of adding another, and a fact that is no longer missing resolves its
 * question. Serialized per owner so two overlapping runs cannot both insert.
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
        const byRemoteId = new Map<string, string>();
        const stale: string[] = [];
        for (const row of open) {
          const remoteId = row.source?.remoteId ?? "";
          const wanted = missing.some((fact) => sourceFor(fact).remoteId === remoteId);
          if (!wanted || byRemoteId.has(remoteId)) stale.push(row.id);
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
        let created = 0;
        for (const fact of missing) {
          const source = sourceFor(fact);
          const existing = byRemoteId.get(source.remoteId ?? "");
          if (existing) {
            questionIds.push(existing);
            continue;
          }
          const [row] = await tx
            .insert(attentionItems)
            .values({
              domain: "finances",
              importance: "normal",
              kind: "follow_up",
              relatedEntityType: financePersonFactRelatedType,
              source,
              status: "open",
              summary: copy[fact].summary,
              title: copy[fact].title,
              userId,
            })
            .returning({ id: attentionItems.id });
          if (!row) throw new Error("The Finance question could not be saved.");
          questionIds.push(row.id);
          created += 1;
        }
        return { created, questionIds, resolved: stale.length, reused: missing.length - created };
      });
    },
  };
}

export type FinancePersonFactQuestions = ReturnType<typeof createFinancePersonFactQuestions>;
