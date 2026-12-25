import {
  auditEvents,
  type Database,
  financeOccurrenceMatchEvents,
  type financeRecurringObligations,
  financeRecurringOccurrences,
  financeRecurringScheduleVersions,
} from "@personal-os/database";
import { and, desc, eq, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import type { FinanceMutationContext } from "./context.js";
import { scheduleTermsRevision } from "./schedule-revision.js";

type Bill = typeof financeRecurringObligations.$inferSelect;
type Versions = typeof financeRecurringScheduleVersions;

const dayAfter = (date: string) => new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);

/**
 * A new cost changes the amount, not the dates, so the schedule in effect goes on at the new cost
 * from the next bill nothing has paid. A schedule that had already stopped applying stays that way:
 * its dates need the person. The caller holds the ledger topology lock and the bill's row.
 */
export async function carryScheduleToNewCost(
  tx: Pick<Database, "select" | "insert">,
  context: FinanceMutationContext,
  before: Bill,
  after: Bill,
  cost: { currencyCode: string; fixedness: Versions["$inferSelect"]["amountBasis"]; asOf: string },
  recordedAt: Date,
) {
  const versions = financeRecurringScheduleVersions;
  const [previous] = await tx
    .select()
    .from(versions)
    .where(and(eq(versions.userId, context.userId), eq(versions.obligationId, before.id)))
    .orderBy(desc(versions.sourceRevision))
    .limit(1);
  if (
    !previous ||
    previous.sourceRevision !== scheduleTermsRevision(before) ||
    previous.cadence !== before.cadence ||
    previous.accountId !== before.accountId
  )
    return;
  const [paid] = await tx
    .select({ date: financeRecurringOccurrences.localDate })
    .from(financeOccurrenceMatchEvents)
    .innerJoin(
      financeRecurringOccurrences,
      and(
        eq(financeRecurringOccurrences.id, financeOccurrenceMatchEvents.occurrenceId),
        eq(financeRecurringOccurrences.userId, context.userId),
      ),
    )
    .innerJoin(versions, eq(versions.id, financeRecurringOccurrences.scheduleVersionId))
    .where(
      and(
        eq(financeOccurrenceMatchEvents.userId, context.userId),
        eq(financeOccurrenceMatchEvents.kind, "match"),
        eq(versions.obligationId, before.id),
        sql`not exists (select 1 from ${financeOccurrenceMatchEvents} reversal where reversal.user_id=${financeOccurrenceMatchEvents.userId} and reversal.reverses_match_id=${financeOccurrenceMatchEvents.id})`,
      ),
    )
    .orderBy(desc(financeRecurringOccurrences.localDate))
    .limit(1);
  // Dates already paid keep the cost they were paid at.
  const effectiveFrom = [
    previous.effectiveFrom,
    before.nextExpectedDate ?? cost.asOf,
    ...(paid ? [dayAfter(paid.date)] : []),
  ]
    .sort()
    .at(-1) as string;
  const { id: supersedesId, ...dates } = previous;
  const [saved] = await tx
    .insert(versions)
    .values({
      ...dates,
      actorUserId: context.userId,
      approvalActor: null,
      recordedAt,
      sourceRevision: after.revision,
      effectiveFrom,
      amountCents: after.expectedAmount,
      amountBasis: cost.fixedness,
      currencyCode: cost.currencyCode,
      supersedesId,
    })
    .returning({ id: versions.id });
  await tx.insert(auditEvents).values(
    auditValues({
      action: "finance.recurring_schedule.confirmed",
      before: { versionId: supersedesId, revision: before.revision },
      after: { versionId: saved?.id, revision: after.revision, effectiveFrom },
      entityId: before.id,
      entityType: "finance_recurring_obligation",
      principal: context,
      requestId: context.requestId,
    }),
  );
}
