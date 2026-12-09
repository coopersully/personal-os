import { attentionItems, auditEvents, type Database } from "@personal-os/database";
import { financeBlockedRunRepair, type WorkspaceBlocker } from "@personal-os/domain";
import { and, eq } from "drizzle-orm";

const repairEntityType = "finance_maintenance_repair";

/**
 * Keeps one open Today item that says why Finance upkeep is paused and who can clear it, and
 * resolves it as soon as a run settles without blockers. Never more than one per person.
 */
export function createFinanceBlockedRunRepairs(db: Database, now: () => Date) {
  return {
    async recordBlockedRun(userId: string, runId: string, blockers: readonly WorkspaceBlocker[]) {
      const repair = financeBlockedRunRepair(blockers);
      await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(attentionItems)
          .where(
            and(
              eq(attentionItems.userId, userId),
              eq(attentionItems.domain, "finances"),
              eq(attentionItems.relatedEntityType, repairEntityType),
              eq(attentionItems.status, "open"),
            ),
          )
          .for("update")
          .limit(1);
        const values = {
          domain: "finances" as const,
          importance: repair.owner === "you" ? ("high" as const) : ("normal" as const),
          kind: "important" as const,
          relatedEntityId: runId,
          relatedEntityType: repairEntityType,
          summary: repair.summary,
          title: repair.title,
        };
        if (
          existing &&
          existing.summary === values.summary &&
          existing.title === values.title &&
          existing.relatedEntityId === runId
        )
          return;
        const [item] = existing
          ? await tx
              .update(attentionItems)
              .set({ ...values, updatedAt: now(), version: existing.version + 1 })
              .where(eq(attentionItems.id, existing.id))
              .returning()
          : await tx
              .insert(attentionItems)
              .values({ ...values, status: "open", userId })
              .returning();
        if (!item) return;
        await tx.insert(auditEvents).values({
          action: existing ? "assistant.attention.updated" : "assistant.attention.created",
          actorId: userId,
          actorType: "system",
          after: { owner: repair.owner, kind: item.kind, domain: item.domain },
          before: null,
          entityId: item.id,
          entityType: "attention_item",
          requestId: `finance-maintenance:${runId}`,
          userId,
        });
      });
    },
    async resolve(userId: string) {
      await db
        .update(attentionItems)
        .set({ status: "resolved", updatedAt: now() })
        .where(
          and(
            eq(attentionItems.userId, userId),
            eq(attentionItems.domain, "finances"),
            eq(attentionItems.relatedEntityType, repairEntityType),
            eq(attentionItems.status, "open"),
          ),
        );
    },
  };
}
export type FinanceBlockedRunRepairs = ReturnType<typeof createFinanceBlockedRunRepairs>;
