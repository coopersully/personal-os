import {
  auditEvents,
  type Database,
  type HabitScheduleEntry,
  habitAdjustments,
  habits,
  reminders,
  trackerDefinitions,
  users,
} from "@personal-os/database";
import {
  addLocalDays,
  type createHabitInputSchema,
  createTaskInputSchema,
  type HabitCheckInInput,
  type HabitDay,
  type HabitKind,
  type HabitList,
  type HabitSuggestion,
  type HabitSuggestionAnswer,
  habitKindSchema,
  localDateAt,
  localDateTimeToUtc,
  localDateToIso,
  parseLocalDate,
  type TrackedHabit,
  type UpdateHabitInput,
} from "@personal-os/domain";
import { and, asc, eq, gte, isNull, lt, or } from "drizzle-orm";
import type { z } from "zod";
import { auditValues } from "./audit.js";
import { readCalendarAvailability } from "./calendar-availability.js";
import { requireDatabaseRecord } from "./database.js";
import { AppError } from "./errors.js";
import {
  answerHabitAdjustment,
  type HabitAdjustment,
  type HabitAvailability,
  type HabitOccurrence,
  type HabitWeekInput,
  habitWeekProgress,
  proposeHabitAdjustment,
} from "./observations/habit-week.js";
import {
  applyStoredObservation,
  createTrackerDefinition,
  ObservationStoreError,
  readStoredObservationState,
  type Transaction,
} from "./observations/observation-store.js";
import type { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

type MutationContext = { principal: Principal; requestId: string };
type HabitRow = typeof habits.$inferSelect;
type Joined = { habit: HabitRow; tracker: typeof trackerDefinitions.$inferSelect };
type Options = {
  db: Database;
  now: () => Date;
  tasks: Pick<ReturnType<typeof createTaskService>, "create" | "trash">;
};
type Interval = { from: Date; to: Date };

const minute = 60_000;
/** Suggested sessions stay inside waking hours, near when the person usually logs. */
const dayStart = 8 * 60;
const dayEnd = 21 * 60;
const defaultSessionStart = 18 * 60;

const shiftDay = (date: string, days: number) =>
  localDateToIso(addLocalDays(parseLocalDate(date), days));
const dayInstant = (date: string, minutes: number, timeZone: string) =>
  localDateTimeToUtc(parseLocalDate(date), minutes, timeZone);
const dayOf = (instant: Date, timeZone: string) => localDateToIso(localDateAt(instant, timeZone));

/** Habit weeks start on Monday. */
export function habitWeekStart(date: string): string {
  const { year, month, day } = parseLocalDate(date);
  return shiftDay(date, -((new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7));
}

/** The schedule entry in effect now, read in that entry's own zone so travel cannot move a week. */
function currentWeek(schedule: readonly HabitScheduleEntry[], now: Date) {
  const ordered = [...schedule].sort((a, b) =>
    b.effectiveFromWeek.localeCompare(a.effectiveFromWeek),
  );
  for (const entry of ordered) {
    const today = dayOf(now, entry.timeZone);
    const start = habitWeekStart(today);
    if (entry.effectiveFromWeek <= start) return { entry, start, today };
  }
  // The clock is behind the first week, for example just after flying west.
  const entry = requireDatabaseRecord(ordered.at(-1), "The habit has no target.");
  return { entry, start: entry.effectiveFromWeek, today: entry.effectiveFromWeek };
}

/** Changes take effect next Monday, except a target set in the habit's own first week. */
function nextSchedule(
  schedule: readonly HabitScheduleEntry[],
  now: Date,
  change: { sessions?: number | undefined; timeZone?: string | undefined },
): HabitScheduleEntry[] {
  const { start, entry } = currentWeek(schedule, now);
  const latest = schedule.reduce((a, b) => (b.effectiveFromWeek > a.effectiveFromWeek ? b : a));
  const revision = Math.max(...schedule.map((item) => item.revision)) + 1;
  const first = schedule.every((item) => item.effectiveFromWeek >= start);
  const kept = [...schedule];
  if (change.sessions !== undefined && first && change.sessions !== entry.sessions) {
    kept[kept.indexOf(entry)] = { ...entry, sessions: change.sessions, revision };
  }
  const upcoming = {
    effectiveFromWeek: shiftDay(start, 7),
    sessions: change.sessions ?? latest.sessions,
    timeZone: change.timeZone ?? latest.timeZone,
    revision: revision + 1,
  };
  const settled = kept.filter((item) => item.effectiveFromWeek <= start);
  const current = requireDatabaseRecord(
    settled.find((item) => item.effectiveFromWeek === (first ? start : entry.effectiveFromWeek)) ??
      settled.at(-1),
    "The habit has no target.",
  );
  return current.sessions === upcoming.sessions && current.timeZone === upcoming.timeZone
    ? settled
    : [...settled, upcoming];
}

export function createHabitService({ db, now, tasks }: Options) {
  const human = (principal: Principal) => principal.actorType === "user";

  async function load(
    tx: Database | Transaction,
    principal: Principal,
    id?: string,
    options: { lock?: boolean } = {},
  ): Promise<Joined[]> {
    const query = tx
      .select({ habit: habits, tracker: trackerDefinitions })
      .from(habits)
      .innerJoin(
        trackerDefinitions,
        and(
          eq(trackerDefinitions.userId, habits.userId),
          eq(trackerDefinitions.id, habits.trackerId),
        ),
      )
      .where(and(eq(habits.userId, principal.userId), id ? eq(habits.id, id) : undefined))
      .orderBy(asc(habits.createdAt), asc(habits.id));
    const rows = await (options.lock ? query.for("update", { of: habits }) : query);
    // Until agents can hold a grant for one, a private habit does not exist for them.
    return rows.filter(
      ({ tracker }) => human(principal) || !(tracker.sensitive || tracker.historicalSensitive),
    );
  }
  async function find(
    tx: Database | Transaction,
    principal: Principal,
    id: string,
    options?: { lock?: boolean },
  ) {
    const [row] = await load(tx, principal, id, options);
    if (!row) throw new AppError("not_found", "The habit was not found.");
    return row;
  }

  function project(
    { habit, tracker }: Joined,
    stored: Awaited<ReturnType<typeof readStoredObservationState>>,
  ) {
    const at = now();
    const { entry, start, today } = currentWeek(habit.schedule, at);
    const { timeZone } = entry;
    const dates = Array.from({ length: 7 }, (_, index) => shiftDay(start, index));
    const elapsed = dates.filter((date) => date <= today);
    // Each day is one window, so two walks on a Tuesday count as one day.
    const occurrences: HabitOccurrence[] = elapsed.map((date) => ({
      ownerId: habit.userId,
      habitId: habit.id,
      id: date,
      windowId: date,
      localDate: date,
      startsAt: dayInstant(date, 0, timeZone).toISOString(),
      endsAt: dayInstant(shiftDay(date, 1), 0, timeZone).toISOString(),
      state: "planned",
    }));
    const links = stored.state.records.flatMap((record) => {
      const latest = record.history.at(-1);
      if (record.definition.id !== tracker.id || !latest) return [];
      const date = dayOf(new Date(latest.observedAt), timeZone);
      return elapsed.includes(date)
        ? [{ ownerId: habit.userId, observationId: record.id, occurrenceId: date }]
        : [];
    });
    const input: HabitWeekInput = {
      week: {
        ownerId: habit.userId,
        habitId: habit.id,
        trackerId: tracker.id,
        weekStart: start,
        timeZone,
        targets: habit.schedule.map(({ effectiveFromWeek, sessions, revision }) => ({
          effectiveFromWeek,
          sessions,
          revision,
        })),
        paused: habit.pausedAt !== null,
        minimumMinutes: habit.sessionMinutes,
      },
      observations: stored.state,
      occurrences,
      links,
      scope: {
        ownerId: habit.userId,
        trackerIds: [tracker.id],
        readableTrackerIds: [tracker.id],
        // `load` already dropped private habits for anyone but their owner.
        sensitiveTrackerIds: [tracker.id],
        trackerDefinitions: stored.definitions,
      },
    };
    const progress = habitWeekProgress(input);
    const sources = new Map(
      stored.state.records.map((record) => [
        record.id,
        record.history.at(-1)?.source.kind ?? ("direct" as const),
      ]),
    );
    const days = dates.map((date): HabitDay => {
      const entries = progress.contributions
        .filter((item) => item.occurrenceId === date)
        .map((item) => ({
          id: item.observationId,
          revision: item.revision,
          value: item.value,
          source: sources.get(item.observationId) ?? ("direct" as const),
        }));
      return {
        date,
        state: entries.length ? "logged" : date > today ? "upcoming" : "open",
        entries,
      };
    });
    const next = habit.schedule.find((item) => item.effectiveFromWeek > start);
    const view: TrackedHabit = {
      id: habit.id,
      trackerId: tracker.id,
      name: habit.name,
      cue: habit.cue,
      kind: habitKindSchema.parse(tracker.kind),
      unit: tracker.unit,
      sensitive: tracker.sensitive || tracker.historicalSensitive,
      paused: habit.pausedAt !== null,
      archived: habit.archivedAt !== null,
      sessionMinutes: habit.sessionMinutes,
      daysPerWeek: entry.sessions,
      nextDaysPerWeek: next && next.sessions !== entry.sessions ? next.sessions : null,
      revision: habit.revision,
      createdAt: habit.createdAt.toISOString(),
      week: { start, timeZone, completed: progress.completed ?? 0, days },
    };
    return { input, progress, view, today };
  }
  type Projection = ReturnType<typeof project>;

  /** Behind the pace its own target sets, after half the week and never in a habit's first week. */
  function slipping({ view, today }: Projection) {
    const elapsed = view.week.days.filter((day) => day.date < today).length;
    return (
      !view.paused &&
      !view.archived &&
      elapsed >= 3 &&
      dayOf(new Date(view.createdAt), view.week.timeZone) < view.week.start &&
      view.week.completed < Math.round((view.daysPerWeek * elapsed) / 7)
    );
  }

  /** Time the calendar and planned Tasks leave open, or null when the calendar is not certain. */
  async function freeTime(tx: Database | Transaction, userId: string) {
    const from = now();
    const to = new Date(from.getTime() + 8 * 1440 * minute);
    const calendar = await readCalendarAvailability(tx, { userId, now: from, from, to });
    if (!calendar.coverage.complete) return null;
    const planned = await tx
      .select({ from: reminders.scheduledAt, minutes: reminders.estimateMinutes })
      .from(reminders)
      .where(
        and(
          // Reserved time belongs to whoever holds the Task, also in a shared Project.
          or(
            eq(reminders.assigneeUserId, userId),
            and(eq(reminders.userId, userId), isNull(reminders.assigneeUserId)),
          ),
          isNull(reminders.deletedAt),
          eq(reminders.taskLifecycle, "open"),
          gte(reminders.scheduledAt, new Date(from.getTime() - 1440 * minute)),
          lt(reminders.scheduledAt, to),
        ),
      );
    const busy: Interval[] = planned.flatMap((task) =>
      task.from
        ? [{ from: task.from, to: new Date(task.from.getTime() + (task.minutes ?? 30) * minute) }]
        : [],
    );
    return (start: Date, end: Date) =>
      calendar.windows.some((window) => window.from <= start && window.to >= end) &&
      !busy.some((block) => block.from < end && block.to > start);
  }
  type IsFree = NonNullable<Awaited<ReturnType<typeof freeTime>>>;

  const slot = (start: Date, minutes: number, weekEnd: Date): HabitAvailability => ({
    id: start.toISOString(),
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + minutes * minute).toISOString(),
    revision: String(minutes),
    expiresAt: weekEnd.toISOString(),
  });

  /** One slot for each remaining day without an entry, closest to the usual time. */
  function openSlots(item: Projection, stored: Projection["input"]["observations"], free: IsFree) {
    const { view, today } = item;
    const { timeZone, start } = view.week;
    const weekEnd = dayInstant(shiftDay(start, 7), 0, timeZone);
    const last = stored.records
      .filter((record) => record.definition.id === view.trackerId && !record.trashed)
      .flatMap((record) => record.history.at(-1) ?? [])
      .filter((entry) => entry.source.kind !== "chart")
      .sort((a, b) => b.observedAt.localeCompare(a.observedAt))[0];
    let usual = defaultSessionStart;
    if (last) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(new Date(last.observedAt));
      const part = (type: string) => Number(parts.find((value) => value.type === type)?.value);
      usual = Math.round((part("hour") * 60 + part("minute")) / 30) * 30;
    }
    const latest = dayEnd - view.sessionMinutes;
    usual = Math.max(dayStart, Math.min(usual, latest));
    const starts = Array.from({ length: Math.floor((latest - dayStart) / 30) + 1 }, (_, index) =>
      Math.min(latest, dayStart + index * 30),
    ).sort((a, b) => Math.abs(a - usual) - Math.abs(b - usual) || a - b);
    const soonest = now().getTime() + 30 * minute;
    return view.week.days
      .filter((day) => day.date >= today && day.state !== "logged")
      .flatMap((day) => {
        for (const start of [usual, ...starts]) {
          const candidate = slot(
            dayInstant(day.date, start, timeZone),
            view.sessionMinutes,
            weekEnd,
          );
          if (
            Date.parse(candidate.startsAt) >= soonest &&
            free(new Date(candidate.startsAt), new Date(candidate.endsAt))
          )
            return [candidate];
        }
        return [];
      });
  }

  const context = (item: Projection, availability: readonly HabitAvailability[]) => ({
    current: item.input,
    availability,
    availabilityScope: {
      ownerId: item.input.week.ownerId,
      slotIds: availability.map((entry) => entry.id),
    },
    availabilityCoverage: "complete" as const,
    now: now().toISOString(),
  });

  async function read(tx: Database | Transaction, principal: Principal, id: string) {
    const row = await find(tx, principal, id);
    const stored = await readStoredObservationState(tx, principal.userId, [row.tracker.id]);
    return { row, stored, item: project(row, stored) };
  }

  async function audit(
    tx: Transaction,
    action: string,
    entityId: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    mutation: MutationContext,
  ) {
    await tx
      .insert(auditEvents)
      .values(auditValues({ action, after, before, entityId, entityType: "habit", ...mutation }));
  }
  /** Names, cues and entries stay out of the activity log. */
  const auditable = (row: HabitRow) => ({
    archived: row.archivedAt !== null,
    paused: row.pausedAt !== null,
    revision: row.revision,
    schedule: row.schedule,
  });

  return {
    async list(principal: Principal): Promise<HabitList> {
      return db.transaction(
        async (tx) => {
          const rows = await load(tx, principal);
          const stored = await readStoredObservationState(
            tx,
            principal.userId,
            rows.map(({ tracker }) => tracker.id),
          );
          const items = rows.map((row) => project(row, stored));
          const suggestions: HabitSuggestion[] = [];
          const behind = items.filter(slipping);
          // A slot reveals open calendar time, so it needs Calendar access as well.
          if (behind.length && (human(principal) || principal.scopes.has("calendar:read"))) {
            const answered = await tx
              .select({ id: habitAdjustments.habitId, week: habitAdjustments.weekStart })
              .from(habitAdjustments)
              .where(eq(habitAdjustments.userId, principal.userId));
            const open = behind.filter(
              ({ view }) =>
                !answered.some((row) => row.id === view.id && row.week === view.week.start),
            );
            const free = open.length ? await freeTime(tx, principal.userId) : null;
            const taken: Interval[] = [];
            for (const item of free ? open : []) {
              const slots = openSlots(
                item,
                stored.state,
                (start, end) =>
                  !!free?.(start, end) &&
                  !taken.some((block) => block.from < end && block.to > start),
              );
              const proposal = proposeHabitAdjustment({ ...context(item, slots), decisions: [] });
              if (!proposal) continue;
              const { startsAt, endsAt } = proposal.availability;
              taken.push({ from: new Date(startsAt), to: new Date(endsAt) });
              suggestions.push({
                habitId: item.view.id,
                weekStart: item.view.week.start,
                evidence: proposal.evidence,
                name: item.view.name,
                completed: item.view.week.completed,
                daysPerWeek: item.view.daysPerWeek,
                startsAt,
                endsAt,
                timeZone: item.view.week.timeZone,
              });
            }
          }
          return { habits: items.map((item) => item.view), suggestions };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },

    async create(
      input: z.output<typeof createHabitInputSchema>,
      mutation: MutationContext,
    ): Promise<TrackedHabit> {
      const { principal } = mutation;
      if (input.sensitive && !human(principal))
        throw new AppError("forbidden", "Only the person can add a private habit.");
      return db.transaction(async (tx) => {
        const [user] = await tx
          .select({ timeZone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, principal.userId))
          // Serializes a retried create for one person.
          .for("update");
        if (!user) throw new AppError("not_found", "Account not found.");
        const [existing] = await load(tx, principal, input.id);
        if (existing) return (await read(tx, principal, input.id)).item.view;
        let trackerId = input.trackerId;
        if (trackerId) {
          const [tracker] = await tx
            .select()
            .from(trackerDefinitions)
            .where(
              and(
                eq(trackerDefinitions.userId, principal.userId),
                eq(trackerDefinitions.id, trackerId),
                isNull(trackerDefinitions.archivedAt),
              ),
            );
          if (!tracker) throw new AppError("not_found", "The tracker was not found.");
          if (!habitKindSchema.safeParse(tracker.kind).success)
            throw new AppError("invalid_request", "A rating or text tracker cannot be a habit.");
          const [used] = await tx
            .select({ id: habits.id })
            .from(habits)
            .where(and(eq(habits.userId, principal.userId), eq(habits.trackerId, trackerId)));
          if (used) throw new AppError("conflict", "That tracker already has a habit.");
        } else {
          try {
            const tracker = await createTrackerDefinition(tx, principal.userId, {
              name: input.name,
              kind: input.kind,
              unit: input.unit ?? (input.kind === "duration" ? "minutes" : null),
              sensitive: input.sensitive,
            });
            trackerId = tracker.id;
          } catch (error) {
            if (error instanceof ObservationStoreError)
              throw new AppError("invalid_request", error.message);
            throw error;
          }
        }
        const [row] = await tx
          .insert(habits)
          .values({
            id: input.id,
            userId: principal.userId,
            trackerId,
            name: input.name,
            cue: input.cue,
            sessionMinutes: input.sessionMinutes,
            createdAt: now(),
            schedule: [
              {
                effectiveFromWeek: habitWeekStart(dayOf(now(), user.timeZone)),
                sessions: input.daysPerWeek,
                timeZone: user.timeZone,
                revision: 1,
              },
            ],
          })
          .onConflictDoNothing()
          .returning();
        // An ID held by another account is refused without saying whose it is.
        if (!row) throw new AppError("conflict", "Choose a new habit ID.");
        await audit(tx, "habit.created", row.id, null, auditable(row), mutation);
        return (await read(tx, principal, row.id)).item.view;
      });
    },

    async update(
      id: string,
      input: UpdateHabitInput,
      mutation: MutationContext,
    ): Promise<TrackedHabit> {
      const { principal } = mutation;
      return db.transaction(async (tx) => {
        const { habit: before } = await find(tx, principal, id, { lock: true });
        if (before.revision !== input.expectedRevision)
          throw new AppError("conflict", "This habit changed. Refresh before trying again.");
        const at = now();
        const [after] = await tx
          .update(habits)
          .set({
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.cue === undefined ? {} : { cue: input.cue }),
            ...(input.sessionMinutes === undefined ? {} : { sessionMinutes: input.sessionMinutes }),
            ...(input.daysPerWeek === undefined
              ? {}
              : { schedule: nextSchedule(before.schedule, at, { sessions: input.daysPerWeek }) }),
            ...(input.paused === undefined
              ? {}
              : { pausedAt: input.paused ? (before.pausedAt ?? at) : null }),
            ...(input.archived === undefined
              ? {}
              : { archivedAt: input.archived ? (before.archivedAt ?? at) : null }),
            revision: before.revision + 1,
            updatedAt: at,
          })
          .where(and(eq(habits.userId, principal.userId), eq(habits.id, id)))
          .returning();
        const row = requireDatabaseRecord(after, "The habit could not be updated.");
        if (input.name !== undefined)
          await tx
            .update(trackerDefinitions)
            .set({ name: input.name, updatedAt: at })
            .where(
              and(
                eq(trackerDefinitions.userId, principal.userId),
                eq(trackerDefinitions.id, row.trackerId),
              ),
            );
        await audit(tx, "habit.updated", id, auditable(before), auditable(row), mutation);
        return (await read(tx, principal, id)).item.view;
      });
    },

    async checkIn(
      id: string,
      input: HabitCheckInInput,
      mutation: MutationContext,
    ): Promise<TrackedHabit> {
      const { principal } = mutation;
      return db.transaction(async (tx) => {
        const { habit, tracker } = await find(tx, principal, id, { lock: true });
        const { item } = await read(tx, principal, id);
        const day = item.view.week.days.find((entry) => entry.date === input.date);
        if (!day || day.state === "upcoming")
          throw new AppError("invalid_request", "Choose a day of this week, up to today.");
        if (habit.archivedAt) throw new AppError("conflict", "Restore this habit before logging.");
        if ((tracker.kind === "yes_no") !== (input.value === true))
          throw new AppError(
            "invalid_request",
            tracker.kind === "yes_no" ? "This habit is a check-off." : "Enter an amount.",
          );
        // A second device checking off the same day finds it done.
        if (tracker.kind === "yes_no" && day.state === "logged") return item.view;
        const at = now();
        const { timeZone } = item.view.week;
        await applyStoredObservation(
          tx,
          {
            kind: "record",
            ownerId: principal.userId,
            definition: {
              id: tracker.id,
              kind: tracker.kind,
              unit: tracker.unit,
              sensitive: tracker.sensitive,
              historicalSensitive: tracker.historicalSensitive,
            },
            source: { kind: "direct", id: input.entryId },
            sourceRevision: 1,
            requestId: `habit:${input.entryId}`,
            actorId: principal.actorId,
            value: input.value,
            // An earlier day has no known time, so it is recorded at midday.
            observedAt: (input.date === item.today
              ? at
              : dayInstant(input.date, 720, timeZone)
            ).toISOString(),
            recordedAt: at.toISOString(),
            timeZone,
          },
          {
            ownerId: principal.userId,
            actorId: principal.actorId,
            writableTrackerIds: [tracker.id],
            sensitiveTrackerIds: [tracker.id],
          },
        );
        // Someone who moved keeps this week's days; next week follows the new zone.
        const [user] = await tx
          .select({ timeZone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, principal.userId));
        const schedule = nextSchedule(habit.schedule, at, { timeZone: user?.timeZone });
        // The amount stays out of the activity log; the entry itself holds it.
        await audit(tx, "habit.logged", id, null, { date: input.date }, mutation);
        if (JSON.stringify(schedule) !== JSON.stringify(habit.schedule))
          await tx.update(habits).set({ schedule }).where(eq(habits.id, id));
        return (await read(tx, principal, id)).item.view;
      });
    },

    /** Yes plans one Task at the suggested time. It never logs the habit. */
    async answerSuggestion(id: string, input: HabitSuggestionAnswer, mutation: MutationContext) {
      const { principal } = mutation;
      const key = and(
        eq(habitAdjustments.userId, principal.userId),
        eq(habitAdjustments.habitId, id),
        eq(habitAdjustments.weekStart, input.weekStart),
      );
      const { row, item } = await read(db, principal, id);
      const [prior] = await db.select().from(habitAdjustments).where(key);
      if (prior) {
        if (prior.status === input.answer) return { status: prior.status, taskId: prior.taskId };
        throw new AppError("conflict", "This suggestion was already answered.");
      }
      if (item.view.week.start !== input.weekStart)
        throw new AppError("conflict", "That week is over.");
      const starts = new Date(input.startsAt);
      const { timeZone } = item.view.week;
      const chosen = slot(
        starts,
        row.habit.sessionMinutes,
        dayInstant(shiftDay(input.weekStart, 7), 0, timeZone),
      );
      const values = {
        userId: principal.userId,
        habitId: id,
        weekStart: input.weekStart,
        status: input.answer,
        evidence: input.evidence,
        startsAt: starts,
        endsAt: new Date(chosen.endsAt),
      };
      if (input.answer === "dismissed") {
        await db.insert(habitAdjustments).values(values).onConflictDoNothing();
        return { status: input.answer, taskId: null };
      }
      const free = await freeTime(db, principal.userId);
      const decision: HabitAdjustment = {
        id: JSON.stringify([principal.userId, id, input.weekStart]),
        ownerId: principal.userId,
        habitId: id,
        weekStart: input.weekStart,
        revision: 1,
        status: "proposed",
        evidence: input.evidence,
        availability: chosen,
      };
      try {
        answerHabitAdjustment(decision, {
          ...context(item, free?.(starts, new Date(chosen.endsAt)) ? [chosen] : []),
          ownerId: principal.userId,
          expectedRevision: 1,
          evidence: input.evidence,
          status: "accepted",
        });
      } catch {
        throw new AppError("conflict", "That time or this week's progress changed.");
      }
      const task = await tasks.create(
        createTaskInputSchema.parse({
          title: row.habit.name,
          scheduledAt: chosen.startsAt,
          estimateMinutes: row.habit.sessionMinutes,
          timezone: timeZone,
        }),
        mutation,
        async (tx, after) => {
          const [saved] = await tx
            .insert(habitAdjustments)
            .values({ ...values, taskId: after.id })
            .onConflictDoNothing()
            .returning();
          // Two devices answering at once make one Task: the loser rolls back here.
          if (!saved) throw new AppError("conflict", "This suggestion was already answered.");
        },
      );
      return { status: input.answer, taskId: task.id };
    },

    async undoSuggestion(id: string, weekStart: string, mutation: MutationContext) {
      const { principal } = mutation;
      await find(db, principal, id);
      const key = and(
        eq(habitAdjustments.userId, principal.userId),
        eq(habitAdjustments.habitId, id),
        eq(habitAdjustments.weekStart, weekStart),
      );
      const [prior] = await db.select().from(habitAdjustments).where(key);
      if (!prior) return;
      if (prior.taskId) {
        const [task] = await db
          .select({ revision: reminders.taskRevision, deletedAt: reminders.deletedAt })
          .from(reminders)
          .where(and(eq(reminders.userId, principal.userId), eq(reminders.id, prior.taskId)));
        if (task && !task.deletedAt)
          await tasks.trash(prior.taskId, { expectedRevision: task.revision ?? 1 }, mutation);
      }
      await db.delete(habitAdjustments).where(key);
    },
  };
}
