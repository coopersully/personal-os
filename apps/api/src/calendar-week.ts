import {
  type AccessScope,
  addLocalDays,
  idSchema,
  isoDateTimeSchema,
  localDateAt,
  localDateRange,
  localDateTimeToUtc,
  localDateToIso,
  type WeekTaskPicks,
} from "@personal-os/domain";
import type { CalendarAvailability } from "./calendar-availability.js";

// Read-only subset of C9's WeekTaskPicks (b1b035f0c). A legacy, unversioned
// answer cannot drive this handoff. The producer owns eligibility and rank.
type PickRow = Pick<
  WeekTaskPicks["picks"][number],
  "taskId" | "estimateMinutes" | "dueAt" | "scheduledAt"
> & {
  taskRevision: number;
  readinessRevision: number | null;
};
export type Picks = Pick<WeekTaskPicks, "weekOf" | "pickedAt"> & {
  pickId: string;
  pickRevision: number;
  picks: PickRow[];
};
type Interval = { from: Date; to: Date };
type Span = { from: number; to: number };
type Reservation = Interval & { taskId: string; weekOf: string } & (
    | { state: "accepted" }
    | { state: "waiting"; cardId: string }
  );
export type WeekRequest = {
  userId: string;
  now: Date;
  zone: string;
  weekOf: string;
  scopes: ReadonlySet<AccessScope>;
  optedIn: boolean;
  skippedWeeks: readonly string[];
  expectedPick?: Pick<Picks, "pickId" | "pickRevision"> & {
    candidates?: readonly Pick<Candidate, "taskId" | "taskRevision" | "readinessRevision">[];
  };
  expectedCapacity?: { availabilityRevision: string; budgetRevision: string };
};

// The coordinator supplies owner-scoped reads, never cached output from another
// run. The budget revision binds opt-in, skips, owner windows, holds and Tasks quota.
export type WeekReaders = {
  currentPicks(userId: string, weekOf: string): Promise<Picks | null>;
  capacity(
    request: Interval & { userId: string; now: Date; weekOf: string },
    batch: Picks,
  ): Promise<{
    userId: string;
    weekOf: string;
    // Omitted means no narrower policy. An empty list means no allowed time.
    ownerWindows?: Interval[];
    availability: Pick<CalendarAvailability, "revision" | "coverage" | "zone" | "windows">;
    budgetRevision: string;
    remainingTaskSlots: number;
    reservations: Reservation[];
  } | null>;
};

type Candidate = Interval & { taskId: string; taskRevision: number; readinessRevision: number };
type Missing = {
  taskId: string;
  reason: "unknown_duration" | "unchecked_readiness" | "capacity" | "no_window";
};

const minute = 60_000;
const positiveInteger = (value: number | null): value is number =>
  value !== null && Number.isSafeInteger(value) && value > 0;

function validPick(pick: PickRow) {
  return (
    idSchema.safeParse(pick.taskId).success &&
    positiveInteger(pick.taskRevision) &&
    (pick.readinessRevision === null || positiveInteger(pick.readinessRevision)) &&
    (pick.estimateMinutes === null || positiveInteger(pick.estimateMinutes)) &&
    (pick.dueAt === null || isoDateTimeSchema.safeParse(pick.dueAt).success) &&
    pick.scheduledAt === null
  );
}

const validInterval = ({ from, to }: Interval) =>
  from instanceof Date && to instanceof Date && from < to;

export function validWeekLimits({
  ownerWindows,
  remainingTaskSlots,
}: {
  ownerWindows?: Interval[];
  remainingTaskSlots: number;
}) {
  return (
    Number.isSafeInteger(remainingTaskSlots) &&
    remainingTaskSlots >= 0 &&
    (ownerWindows === undefined || ownerWindows.every(validInterval))
  );
}

function wakingSpans(intervals: Interval[], days: Span[]) {
  const ordered = intervals
    .flatMap(({ from, to }) =>
      days.map((day) => ({
        from: Math.max(day.from, from.getTime()),
        to: Math.min(day.to, to.getTime()),
      })),
    )
    .filter((span) => span.to > span.from)
    .sort((a, b) => a.from - b.from);
  const merged: Span[] = [];
  for (const span of ordered) {
    const prior = merged.at(-1);
    if (prior && span.from <= prior.to) prior.to = Math.max(prior.to, span.to);
    else merged.push(span);
  }
  return merged;
}

const duration = (spans: Span[]) => spans.reduce((sum, span) => sum + span.to - span.from, 0);

/** People book on the quarter hour, so a gap that opens at 10:10 is offered from 10:15. */
const quarter = 15 * minute;
const onQuarter = (at: number) => Math.ceil(at / quarter) * quarter;

/**
 * Pure slot finding for one week: Tasks' picks in order against Calendar's free time. It reads
 * through the caller's snapshot and never writes. The week plan turns the result into cards, and
 * each yes revalidates its own task and time.
 */
export async function calendarWeekCandidates(
  request: WeekRequest,
  source:
    | WeekReaders
    | ((
        range: Parameters<WeekReaders["capacity"]>[0],
      ) => Promise<WeekReaders | { status: "skipped" | "stale" | "waiting" }>),
) {
  const { userId, weekOf, zone, now, scopes, expectedPick } = request;
  if (!scopes.has("calendar:read") || !scopes.has("tasks:read"))
    return { status: "denied" } as const;
  if (!request.optedIn || request.skippedWeeks.includes(weekOf))
    return { status: "skipped" } as const;
  const today = localDateAt(now, zone);
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
  // The week ahead, or what is left of this one.
  const nextMonday = addLocalDays(today, weekday === 0 ? 1 : 8 - weekday);
  const monday = [addLocalDays(nextMonday, -7), nextMonday].find(
    (day) => localDateToIso(day) === weekOf,
  );
  if (!monday) return { status: "wrong_week" } as const;

  const range = localDateRange(monday, addLocalDays(monday, 7), zone);
  const from = new Date(range.from);
  const to = new Date(range.to);
  const input = { userId, weekOf, now, from, to };
  const read = typeof source === "function" ? await source(input) : source;
  if ("status" in read) return read;
  const batch = await read.currentPicks(userId, weekOf);
  if (!batch) return { status: "waiting" } as const;
  if (
    batch.weekOf !== weekOf ||
    !idSchema.safeParse(batch.pickId).success ||
    !isoDateTimeSchema.safeParse(batch.pickedAt).success ||
    Date.parse(batch.pickedAt) > now.getTime() ||
    !positiveInteger(batch.pickRevision) ||
    (expectedPick &&
      (expectedPick.pickId !== batch.pickId || expectedPick.pickRevision !== batch.pickRevision)) ||
    expectedPick?.candidates?.some(
      (preview) =>
        !batch.picks.some(
          (pick) =>
            pick.taskId === preview.taskId &&
            pick.taskRevision === preview.taskRevision &&
            pick.readinessRevision === preview.readinessRevision,
        ),
    ) ||
    !batch.picks.every(validPick) ||
    new Set(batch.picks.map((pick) => pick.taskId)).size !== batch.picks.length
  )
    return { status: "stale" } as const;

  const capacity = await read.capacity(input, batch);
  if (!capacity) return { status: "waiting" } as const;
  const {
    availability,
    budgetRevision,
    reservations: records,
    remainingTaskSlots,
    ownerWindows,
  } = capacity;
  const { expectedCapacity } = request;
  const current = records.filter((item) => item.weekOf === weekOf);
  if (
    capacity.userId !== userId ||
    capacity.weekOf !== weekOf ||
    availability.zone !== zone ||
    !availability.revision?.trim() ||
    !budgetRevision?.trim() ||
    (expectedCapacity &&
      (expectedCapacity.availabilityRevision !== availability.revision ||
        expectedCapacity.budgetRevision !== budgetRevision)) ||
    !availability.windows.every(validInterval) ||
    !validWeekLimits(capacity) ||
    current.some(
      (item) =>
        !validInterval(item) ||
        !idSchema.safeParse(item.taskId).success ||
        (item.state === "waiting" && !item.cardId?.trim()),
    )
  )
    return { status: "stale" } as const;
  const { coverage } = availability;
  if (!coverage?.complete) return { status: "incomplete", coverage } as const;
  if (coverage.reasons.length) return { status: "stale" } as const;
  // The incoming weekly cap uses 08:00–20:00 local. Owner policy can only
  // narrow that envelope. P1 windows already exclude any protected time it knows.
  // Time that has already gone is not free time.
  const earliest = onQuarter(now.getTime());
  const waking = Array.from({ length: 7 }, (_, i) => {
    const day = addLocalDays(monday, i);
    return {
      from: Math.max(earliest, localDateTimeToUtc(day, 8 * 60, zone).getTime()),
      to: localDateTimeToUtc(day, 20 * 60, zone).getTime(),
    };
  }).filter((day) => day.to > day.from);
  const days = ownerWindows === undefined ? waking : wakingSpans(ownerWindows, waking);
  let windows = wakingSpans(availability.windows, days);
  // Only this week's cards consume its quota. Actual busy time from an older
  // reservation crossing midnight is still covered by P1.
  const reservations = current.filter((item) => item.from >= from && item.from < to);
  const holds = reservations.filter((item) => item.state === "accepted");
  const accepted = wakingSpans(holds, days);
  // P1 already removed accepted holds. A free overlap means the two reads disagree.
  if (accepted.some((hold) => windows.some((w) => hold.from < w.to && hold.to > w.from)))
    return { status: "stale" } as const;
  const pending = reservations.filter((item) => item.state === "waiting");
  const waitingCards = new Map<string, Reservation>();
  for (const card of pending) {
    // A waiting choice and a managed hold are separate promises, even for the same task.
    if (holds.some((hold) => card.from < hold.to && hold.from < card.to))
      return { status: "stale" } as const;
    const prior = waitingCards.get(card.cardId);
    if (
      prior &&
      (prior.taskId !== card.taskId ||
        prior.from.getTime() !== card.from.getTime() ||
        prior.to.getTime() !== card.to.getTime())
    )
      return { status: "stale" } as const;
    waitingCards.set(card.cardId, card);
  }
  // A retry can repeat one receipt. Two different promises for the same
  // minutes must be reconciled before their union can inform the budget.
  const distinct = [...waitingCards.values()].sort((a, b) => a.from.getTime() - b.from.getTime());
  let previousEnd: Date | undefined;
  for (const card of distinct) {
    if (previousEnd && card.from < previousEnd) return { status: "stale" } as const;
    previousEnd = card.to;
  }
  const waiting = wakingSpans(distinct, days);
  // Half the original free waking time, less each accepted hold and pending
  // suggestion once. Count mirrored/overlapping time by union.
  let budget =
    (duration(windows) + duration(accepted)) / 2 - duration(wakingSpans(reservations, days));
  for (const occupied of waiting) {
    windows = windows.flatMap((w) =>
      [
        { from: w.from, to: Math.min(w.to, occupied.from) },
        { from: Math.max(w.from, occupied.to), to: w.to },
      ].filter((part) => part.to > part.from),
    );
  }
  const limit = Math.min(7 - waitingCards.size, remainingTaskSlots);
  const candidates: Candidate[] = [];
  const missing: Missing[] = [];
  const reserved = new Set(reservations.map((item) => item.taskId));
  // Spread the week: each task goes to the least planned day that still meets its deadline,
  // rather than filling Monday first.
  const planned = waking.map((day) => duration(wakingSpans(reservations, [day])));
  const dayOf = (at: number) => waking.findIndex((day) => at >= day.from && at < day.to);
  for (const { taskId, taskRevision, readinessRevision, estimateMinutes, dueAt } of batch.picks) {
    if (reserved.has(taskId)) continue;
    if (readinessRevision === null) {
      missing.push({ taskId, reason: "unchecked_readiness" });
      continue;
    }
    if (estimateMinutes === null) {
      missing.push({ taskId, reason: "unknown_duration" });
      continue;
    }
    const length = estimateMinutes * minute;
    if (candidates.length >= limit || length > budget) {
      missing.push({ taskId, reason: "capacity" });
      continue;
    }
    const deadline = dueAt === null ? Infinity : Date.parse(dueAt);
    let best: { window: Span; start: number; day: number; load: number } | undefined;
    for (const window of windows) {
      const start = onQuarter(window.from);
      if (start + length > Math.min(window.to, deadline)) continue;
      const day = dayOf(start);
      const load = planned[day] ?? 0;
      // Windows are in time order, so an equal load keeps the earlier one.
      if (!best || load < best.load) best = { window, start, day, load };
    }
    if (!best) {
      missing.push({ taskId, reason: "no_window" });
      continue;
    }
    const end = best.start + length;
    best.window.from = end;
    planned[best.day] = best.load + length;
    budget -= length;
    candidates.push({
      taskId,
      taskRevision,
      readinessRevision,
      from: new Date(best.start),
      to: new Date(end),
    });
  }
  return {
    status: "ready",
    userId,
    weekOf,
    zone,
    pickId: batch.pickId,
    pickRevision: batch.pickRevision,
    availabilityRevision: availability.revision,
    budgetRevision,
    coverage,
    candidates,
    missing,
  } as const;
}
