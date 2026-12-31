import { auditEvents, type Database, financeIncomeStreams } from "@personal-os/database";
import {
  type ChangeFinancePaydayInput,
  type FinancePayday,
  nextPayCalendarDate,
} from "@personal-os/domain";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

/**
 * When nohmi corrects a confirmed schedule by itself, the activity record holds what it was, so the
 * person can be told and can put it back (docs/product/finance-workspace-plan.md, "Payday").
 */
const corrected = "finance.payday_corrected";
const undone = "finance.payday_correction_undone";
const entityType = "finance_income_stream";

type Reader = Pick<Database, "select">;
type Writer = Pick<Database, "insert" | "select" | "update">;
type Stream = typeof financeIncomeStreams.$inferSelect;
type Context = { principal: Principal; requestId: string };

const scheduleSchema = z.object({
  cadence: z.enum(["weekly", "biweekly", "semimonthly", "monthly"]),
  payCalendarDays: z.array(z.number().int()).nullable(),
  nextExpectedDate: z.iso.date(),
});
type Schedule = z.infer<typeof scheduleSchema>;

const schedule = (row: Stream) => ({
  cadence: row.cadence,
  payCalendarDays: row.payCalendarDays,
  nextExpectedDate: row.nextExpectedDate,
});
const days = (row: { payCalendarDays: number[] | null }) => (row.payCalendarDays ?? []).join(",");

async function latest(reader: Reader, userId: string, streamId: string, actions: string[]) {
  const [event] = await reader
    .select({ action: auditEvents.action, before: auditEvents.before, after: auditEvents.after })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.userId, userId),
        eq(auditEvents.entityType, entityType),
        eq(auditEvents.entityId, streamId),
        inArray(auditEvents.action, actions),
      ),
    )
    .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
    .limit(1);
  return event;
}

export async function recordPayCorrection(
  writer: Writer,
  before: Stream,
  after: Stream,
  context?: Context,
) {
  await writer.insert(auditEvents).values(
    auditValues({
      principal: { actorId: "payday-correction", actorType: "system", userId: after.userId },
      requestId: `payday-correction:${after.id}:${after.revision}`,
      ...context,
      action: corrected,
      entityType,
      entityId: after.id,
      before: schedule(before),
      after: schedule(after),
    }),
  );
}

/** The person put their schedule back, so the same rhythm is never set for them again. */
export async function payCorrectionRefused(
  reader: Reader,
  stream: Pick<Stream, "id" | "userId">,
  cadence: string,
) {
  const event = await latest(reader, stream.userId, stream.id, [undone]);
  return event?.before?.cadence === cadence;
}

/**
 * The correction still in place. Any later change to the schedule ends it, and so does the next
 * paycheck: by then the new dates have proven themselves.
 */
async function standing(reader: Reader, stream: Stream) {
  if (stream.status !== "active") return null;
  const event = await latest(reader, stream.userId, stream.id, [corrected]);
  const before = scheduleSchema.safeParse(event?.before);
  const after = scheduleSchema.safeParse(event?.after);
  if (
    !before.success ||
    !after.success ||
    after.data.cadence !== stream.cadence ||
    after.data.nextExpectedDate !== stream.nextExpectedDate ||
    days(after.data) !== days(stream)
  )
    return null;
  return { before: before.data, after: after.data };
}

export async function readPayCorrection(
  reader: Reader,
  streams: readonly Stream[],
): Promise<FinancePayday["correctedPayday"]> {
  for (const stream of streams) {
    const change = await standing(reader, stream);
    if (change)
      return {
        incomeStreamId: stream.id,
        revision: stream.revision,
        name: stream.displayName,
        cadence: change.after.cadence,
        calendarDays: change.after.payCalendarDays,
        previousCadence: change.before.cadence,
        nextDate: change.after.nextExpectedDate,
      };
  }
  return undefined;
}

/** The earlier schedule, at its next date that has not passed. */
function resumed(before: Schedule, today: string) {
  let next: string | null = before.nextExpectedDate;
  while (next && next <= today) {
    const following = nextPayCalendarDate(next, before.cadence, before.payCalendarDays);
    next = following && following > next ? following : null;
  }
  return next;
}

export async function undoPayCorrection(
  writer: Writer,
  context: Context,
  input: ChangeFinancePaydayInput,
  { today, now }: { today: string; now: Date },
) {
  const { principal } = context;
  if (principal.actorType !== "user")
    throw new AppError("forbidden", "Only the person can put their earlier payday back.");
  const [stream] = await writer
    .select()
    .from(financeIncomeStreams)
    .where(
      and(eq(financeIncomeStreams.userId, principal.userId), eq(financeIncomeStreams.id, input.id)),
    )
    .for("update");
  if (!stream) throw new AppError("not_found", "The income stream was not found.");
  const change = stream.revision === input.expectedRevision ? await standing(writer, stream) : null;
  const next = change && resumed(change.before, today);
  if (!change || !next)
    throw new AppError("conflict", "This payday changed. Refresh and review it again.");
  const [saved] = await writer
    .update(financeIncomeStreams)
    .set({
      cadence: change.before.cadence,
      payCalendarDays: change.before.payCalendarDays,
      nextExpectedDate: next,
      scheduleCarry: null,
      revision: sql`${financeIncomeStreams.revision} + 1`,
      updatedAt: now,
    })
    .where(eq(financeIncomeStreams.id, stream.id))
    .returning();
  if (!saved) throw new AppError("conflict", "This payday changed. Refresh and review it again.");
  await writer.insert(auditEvents).values(
    auditValues({
      ...context,
      action: undone,
      entityType,
      entityId: stream.id,
      before: schedule(stream),
      after: schedule(saved),
    }),
  );
}
