import { createHash } from "node:crypto";
import { calendars, type Database, calendarEvents as events } from "@personal-os/database";
import {
  idSchema,
  type ScheduleProposal,
  type WeekTaskPicks,
  workspaceDecisionRefSchema,
} from "@personal-os/domain";
import { and, eq, gt, isNull, lt, ne, sql } from "drizzle-orm";
import { readCalendarAvailability } from "./calendar-availability.js";
import {
  calendarWeekCandidates,
  type Picks,
  validWeekLimits,
  type WeekReaders,
  type WeekRequest,
} from "./calendar-week.js";
import { listPendingScheduleProposals } from "./routes/schedule-proposals.js";

type Range = Parameters<WeekReaders["capacity"]>[0];
type Capacity = NonNullable<Awaited<ReturnType<WeekReaders["capacity"]>>>;
// C9 b1b035f0c adds revision fields and priority to the existing domain shape.
// Narrow to the service's read method. Calendar never receives its write methods.
type CurrentPicks = Omit<WeekTaskPicks, "picks"> &
  Omit<Picks, "picks"> & {
    picks: (WeekTaskPicks["picks"][number] &
      Picks["picks"][number] & {
        priority: "low" | "medium" | "high";
      })[];
  };
type WeekPolicy = Pick<Capacity, "userId" | "weekOf" | "remainingTaskSlots" | "ownerWindows"> & {
  revision: string;
  zone: string;
  enabled: boolean;
  skipped: boolean;
};
type Sources = {
  tasks(tx: Database): { weekPicks(userId: string, weekOf: string): Promise<CurrentPicks | null> };
  // The owner supplies the current opt-in/skip decision, tighter windows and
  // remaining shared quota after all kinds of Tasks suggestions. Null means unavailable.
  policy(tx: Database, range: Range): Promise<WeekPolicy | null>;
};

function acceptedHolds(db: Database, { userId, from, to }: Range) {
  // C5's scheduledAt is private timing, never proof of a reservation.
  // Only project the task link from the local managed event, never its raw payload.
  return db
    .select({
      id: events.id,
      taskId: sql<string>`${events.raw}->'nohmiTaskHold'->>'taskId'`,
      updatedAt: events.updatedAt,
      from: events.startsAt,
      to: events.endsAt,
    })
    .from(events)
    .innerJoin(
      calendars,
      and(
        eq(calendars.id, events.calendarId),
        eq(calendars.userId, userId),
        eq(calendars.provider, "local"),
        isNull(calendars.deletedAt),
      ),
    )
    .where(
      and(
        eq(events.userId, userId),
        eq(events.provider, "local"),
        isNull(events.deletedAt),
        isNull(events.blockSourceEventId),
        ne(events.status, "cancelled"),
        eq(events.transparency, "busy"),
        eq(events.allDay, false),
        lt(events.startsAt, to),
        gt(events.endsAt, from),
        sql`${events.raw}->'nohmiTaskHold' IS NOT NULL`,
      ),
    )
    .orderBy(events.id);
}

async function readCapacity(tx: Database, range: Range, limits: WeekPolicy, batch: Picks) {
  const { userId, weekOf } = range;
  const availability = await readCalendarAvailability(tx, range);
  const holds = await acceptedHolds(tx, range);
  const reservations: Capacity["reservations"] = [];
  for (const hold of holds) {
    if (!idSchema.safeParse(hold.taskId).success) return null;
    reservations.push({ ...hold, weekOf, state: "accepted" });
  }
  // Reuse the source-current queue. Deferring a choice in Today doesn't free its time.
  const pending: (ScheduleProposal & { decisionRevision?: string })[] =
    await listPendingScheduleProposals(tx, userId, "tasks", range.now);
  const choices = [];
  for (const card of pending.sort((a, b) => a.id.localeCompare(b.id))) {
    const from = new Date(card.scheduledAt);
    if (!Number.isFinite(from.getTime())) return null;
    if (from < range.from || from >= range.to) continue;
    const ref = workspaceDecisionRefSchema.safeParse({
      id: card.id,
      workspace: card.workspace,
      revision: card.decisionRevision ?? "1",
    });
    if (!ref.success || ref.data.workspace !== "tasks") return null;
    const pick = batch.picks.find(
      (row) =>
        row.taskId === card.sourceId && String(row.taskRevision) === card.expectedSourceRevision,
    );
    // Legacy task cards have no end. Never infer a default duration.
    const to =
      card.endsAt !== null
        ? new Date(card.endsAt)
        : pick?.estimateMinutes
          ? new Date(from.getTime() + pick.estimateMinutes * 60_000)
          : null;
    if (!to) return null;
    choices.push([ref.data, card.sourceId, card.expectedSourceRevision, from, to]);
    reservations.push({
      weekOf,
      state: "waiting",
      cardId: card.id,
      taskId: card.sourceId,
      from,
      to,
    });
  }
  const budgetRevision = createHash("sha256")
    .update(
      JSON.stringify([
        userId,
        weekOf,
        limits.revision,
        limits.remainingTaskSlots,
        limits.ownerWindows,
        holds,
        choices,
      ]),
    )
    .digest("hex");
  return { ...limits, availability, budgetRevision, reservations };
}

/** A coordinator can request a preview, never a booking. Every read shares one owner snapshot. */
export function readCalendarWeek(
  db: Database,
  request: WeekRequest & { expectedPolicyRevision: string },
  sources: Sources,
) {
  return db.transaction(
    (tx) =>
      calendarWeekCandidates(request, async (range) => {
        // Validate this Monday's owner policy in the same snapshot before even
        // constructing the Tasks reader. Caller opt-in alone may have gone stale.
        const limits = await sources.policy(tx, range);
        if (!limits) return { status: "waiting" };
        if (
          limits.userId !== range.userId ||
          limits.weekOf !== range.weekOf ||
          limits.zone !== request.zone ||
          !limits.revision?.trim() ||
          limits.revision !== request.expectedPolicyRevision ||
          !validWeekLimits(limits)
        )
          return { status: "stale" };
        if (limits.enabled !== true || limits.skipped !== false) return { status: "skipped" };
        return {
          currentPicks: (userId, weekOf) => sources.tasks(tx).weekPicks(userId, weekOf),
          capacity: (input, batch) => readCapacity(tx, input, limits, batch),
        };
      }),
    { accessMode: "read only", isolationLevel: "repeatable read" },
  );
}
