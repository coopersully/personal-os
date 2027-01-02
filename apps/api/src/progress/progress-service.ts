import {
  calendarAccounts,
  type Database,
  goals,
  habits,
  mailHandledActions,
  mailMessages,
  mailRuleOverrides,
  mailThreads,
  notePages,
  noteVersions,
  reminders,
  ritualOccurrences,
  trackerDefinitions,
  users,
  workspaceDecisionDeferrals,
} from "@personal-os/database";
import {
  type AccessScope,
  AUTOMATED_LOCAL_PART_PATTERN,
  addDays,
  type CalendarEvent,
  dateIn,
  dayNumber,
  formatDateOnly,
  isoDateTimeSchema,
  localDateTimeToUtc,
  middle,
  PROGRESS_OLD_TASK_DAYS,
  PROGRESS_REST_DAYS,
  type ProgressHabit,
  type ProgressMeasureKey,
  type ProgressOverview,
  type ProgressRecords,
  type ProgressSuggestion,
  type ProgressWorkspace,
  parseLocalDate,
  progressOverview,
  progressWeeks,
  progressWorkspaces,
  type WorkspaceProgress,
  workspaceProgress,
} from "@personal-os/domain";
import { and, asc, eq, exists, gt, gte, isNull, lt, min, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { AppError } from "../errors.js";
import type { createFinanceMonthsService } from "../finance/months-service.js";
import { visiblePages } from "../notes/records.js";
import { readStoredObservationState } from "../observations/observation-store.js";
import type { Principal } from "../types.js";

export const progressScopes: Record<ProgressWorkspace, AccessScope> = {
  tasks: "tasks:read",
  mail: "mail:read",
  calendar: "calendar:read",
  finances: "finances:read",
  notes: "notes:read",
};

/** "Not now" is kept beside the other put-off decisions, under an id of its own for each kind. */
const restIds: Record<ProgressSuggestion["kind"], { workspace: RestWorkspace; id: string }> = {
  sort_old_tasks: { workspace: "tasks", id: "70726f67-0000-4000-8000-000000000001" },
  measure_goals: { workspace: "tasks", id: "70726f67-0000-4000-8000-000000000002" },
  clear_replies: { workspace: "mail", id: "70726f67-0000-4000-8000-000000000003" },
  fix_filing: { workspace: "mail", id: "70726f67-0000-4000-8000-000000000004" },
  free_evenings: { workspace: "calendar", id: "70726f67-0000-4000-8000-000000000005" },
  fix_clashes: { workspace: "calendar", id: "70726f67-0000-4000-8000-000000000006" },
  review_spending: { workspace: "finances", id: "70726f67-0000-4000-8000-000000000007" },
};
type RestWorkspace = Exclude<ProgressWorkspace, "notes">;

/** One thing behind a number. `amount` is what it adds, or its value where the middle is shown. */
type Entry = { id: string; title: string; at: Date; path: string | null; amount: number };
/** Each measure's things, by period. Null where nothing is known about that period. */
type Found = Partial<Record<ProgressMeasureKey, (Entry[] | null)[]>>;
type Weeks = { starts: string[]; from: Date; to: Date; timeZone: string };

const dayMs = 86_400_000;
const minutesMs = 60_000;
const recordLimit = 200;
/** A wait is measured from mail up to this long before the first week. */
const replyLookbackDays = 60;
/** Longer "events" are trips and stays, not hours spent with someone. */
const longestEventMs = 16 * 3_600_000;
const eveningStart = 18 * 60;
const eveningEnd = 22 * 60;
const eveningBusyMs = 60 * minutesMs;

type Span = { from: number; to: number };
/** Time covered by spans, counting an overlap once. */
function covered(spans: readonly Span[]): number {
  let total = 0;
  let end = Number.NEGATIVE_INFINITY;
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    total += Math.max(0, span.to - Math.max(span.from, end));
    end = Math.max(end, span.to);
  }
  return total;
}

/** A blank for every week that began before the first record. */
const weekly = (weeks: Weeks, first: Date | null | undefined): (Entry[] | null)[] => {
  const since = first ? dateIn(weeks.timeZone, first) : null;
  return weeks.starts.map((start) => (since !== null && since <= start ? [] : null));
};
/** The week a moment falls in. Out of range gives an index with no list. */
const weekOf = (weeks: Weeks, at: Date) =>
  Math.floor((dayNumber(dateIn(weeks.timeZone, at)) - dayNumber(weeks.starts[0] as string)) / 7);

const automated = new RegExp(AUTOMATED_LOCAL_PART_PATTERN, "i");

export function createProgressService({
  db,
  listEvents,
  months,
  now,
}: {
  db: Database;
  listEvents: (userId: string, query: { from: string; to: string }) => Promise<CalendarEvent[]>;
  months: Pick<ReturnType<typeof createFinanceMonthsService>, "read">;
  now: () => Date;
}) {
  async function ownAddresses(userId: string) {
    const rows = await db
      .select({ email: calendarAccounts.email })
      .from(calendarAccounts)
      .where(eq(calendarAccounts.userId, userId));
    return new Set(rows.flatMap(({ email }) => (email ? [email.trim().toLowerCase()] : [])));
  }

  async function tasks({ userId }: Principal, weeks: Weeks): Promise<Found> {
    // A repeat makes its own next task, so it says nothing about what came in or went out.
    const mine = and(
      sql`coalesce(${reminders.assigneeUserId}, ${reminders.userId}) = ${userId}`,
      eq(reminders.kind, "task"),
      isNull(reminders.taskSeriesId),
      isNull(reminders.taskRecurrence),
      lt(reminders.createdAt, weeks.to),
    );
    const [[begun], rows] = await Promise.all([
      db
        .select({ first: min(reminders.createdAt) })
        .from(reminders)
        .where(mine),
      db
        .select({
          id: reminders.id,
          assigneeId: reminders.assigneeUserId,
          title: reminders.title,
          createdAt: reminders.createdAt,
          completedAt: reminders.completedAt,
          cancelledAt: reminders.taskCancelledAt,
          deletedAt: reminders.deletedAt,
        })
        .from(reminders)
        .where(
          and(
            mine,
            // Anything closed before the first week can't be in a number.
            or(isNull(reminders.completedAt), gte(reminders.completedAt, weeks.from)),
            or(isNull(reminders.taskCancelledAt), gte(reminders.taskCancelledAt, weeks.from)),
            or(isNull(reminders.deletedAt), gte(reminders.deletedAt, weeks.from)),
          ),
        ),
    ]);
    const found = {
      finished: weekly(weeks, begun?.first),
      added: weekly(weeks, begun?.first),
      old_open: weekly(weeks, begun?.first),
    };
    const ends = weeks.starts.map((start) => instant(addDays(start, 7), 0, weeks.timeZone));
    for (const row of rows) {
      const entry = (at: Date): Entry => ({
        id: row.id,
        title: row.title,
        at,
        path: row.deletedAt ? null : `/tasks?task=${row.id}`,
        amount: 1,
      });
      if (!row.deletedAt) {
        found.added[weekOf(weeks, row.createdAt)]?.push(entry(row.createdAt));
        if (row.completedAt)
          found.finished[weekOf(weeks, row.completedAt)]?.push(entry(row.completedAt));
      }
      const closed = [row.completedAt, row.cancelledAt, row.deletedAt].flatMap((at) =>
        at ? [at.getTime()] : [],
      );
      const closedAt = closed.length ? Math.min(...closed) : Number.POSITIVE_INFINITY;
      const oldAt = row.createdAt.getTime() + PROGRESS_OLD_TASK_DAYS * dayMs;
      // One handed to somebody in a shared project isn't for this person alone to sort.
      ends.forEach((end, index) => {
        if (!row.assigneeId && oldAt <= end.getTime() && closedAt > end.getTime())
          found.old_open[index]?.push(entry(row.createdAt));
      });
    }
    return found;
  }

  async function goalCounts({ userId }: Principal, today: string) {
    const rows = await db
      .select({ measure: goals.measure, targetDate: goals.targetDate })
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.status, "active")));
    return {
      active: rows.length,
      withoutMeasure: rows.filter(({ measure }) => !measure).length,
      pastDate: rows.filter(({ targetDate }) => targetDate !== null && targetDate < today).length,
    };
  }

  async function habitWeeks(principal: Principal, weeks: Weeks): Promise<ProgressHabit[]> {
    const { userId } = principal;
    const [all, days] = await Promise.all([
      db
        .select({ habit: habits, tracker: trackerDefinitions })
        .from(habits)
        .innerJoin(
          trackerDefinitions,
          and(
            eq(trackerDefinitions.userId, habits.userId),
            eq(trackerDefinitions.id, habits.trackerId),
          ),
        )
        .where(and(eq(habits.userId, userId), isNull(habits.archivedAt)))
        .orderBy(asc(habits.createdAt), asc(habits.id)),
      db
        .select({ data: ritualOccurrences.data, date: ritualOccurrences.localDate })
        .from(ritualOccurrences)
        .where(
          and(
            eq(ritualOccurrences.userId, userId),
            gte(ritualOccurrences.localDate, weeks.starts[0] as string),
            lt(ritualOccurrences.localDate, addDays(weeks.starts.at(-1) as string, 7)),
          ),
        )
        .orderBy(asc(ritualOccurrences.localDate)),
    ]);
    // A private habit does not exist for an agent, as on the Habits page.
    const shown = all.filter(
      ({ tracker }) =>
        principal.actorType === "user" || !(tracker.sensitive || tracker.historicalSensitive),
    );
    const { state } = shown.length
      ? await readStoredObservationState(
          db,
          userId,
          shown.map(({ tracker }) => tracker.id),
        )
      : { state: { records: [] } };
    const tracked = shown.map(({ habit, tracker }): ProgressHabit => {
      const logged = new Set(
        state.records.flatMap((record) => {
          const latest = record.history.at(-1);
          return record.definition.id === tracker.id &&
            latest?.value &&
            !record.erased &&
            !record.trashed
            ? [dateIn(habit.schedule[0]?.timeZone ?? weeks.timeZone, new Date(latest.observedAt))]
            : [];
        }),
      );
      const schedule = [...habit.schedule].sort((a, b) =>
        b.effectiveFromWeek.localeCompare(a.effectiveFromWeek),
      );
      return {
        id: habit.id,
        kind: "habit",
        name: habit.name,
        paused: habit.pausedAt !== null,
        weeks: weeks.starts.map((start) => {
          const target = schedule.find((entry) => entry.effectiveFromWeek <= start)?.sessions;
          return target
            ? {
                done: Array.from({ length: 7 }, (_, day) => addDays(start, day)).filter((date) =>
                  logged.has(date),
                ).length,
                target,
              }
            : null;
        }),
      };
    });
    const rituals = new Map<string, ProgressHabit>();
    for (const { data, date } of days) {
      const { definition, status } = data;
      if (definition.trigger === "event" || status === "cancelled_configuration") continue;
      const ritual = rituals.get(definition.id) ?? {
        id: definition.id,
        kind: "ritual" as const,
        name: "",
        paused: false,
        weeks: weeks.starts.map(() => null),
      };
      const index = weeks.starts.findLastIndex((start) => start <= date);
      const week = ritual.weeks[index] ?? { done: 0, target: 0 };
      ritual.weeks[index] = {
        done: week.done + (status === "completed" ? 1 : 0),
        target: week.target + 1,
      };
      ritual.name = definition.title;
      rituals.set(definition.id, ritual);
    }
    return [
      ...tracked,
      ...[...rituals.values()].map((ritual) => ({ ...ritual, paused: !ritual.weeks.at(-1) })),
    ];
  }

  async function mail({ userId }: Principal, weeks: Weeks): Promise<Found> {
    const from = new Date(weeks.from.getTime() - replyLookbackDays * dayMs);
    const reply = alias(mailMessages, "reply");
    const own = sql`(select lower(trim(${calendarAccounts.email})) from ${calendarAccounts} where ${calendarAccounts.userId} = ${userId})`;
    const sender = (table: typeof mailMessages | typeof reply) =>
      sql<string>`lower(trim(coalesce(${table.from}->>'address', '')))`;
    const [addresses, messages, handled, kept, [firstMail], [firstHandled]] = await Promise.all([
      ownAddresses(userId),
      db
        .select({
          id: mailMessages.id,
          threadId: mailMessages.threadId,
          subject: mailThreads.subject,
          sender: sender(mailMessages),
          at: mailMessages.receivedAt,
        })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
        .where(
          and(
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
            gte(mailMessages.receivedAt, from),
            lt(mailMessages.receivedAt, weeks.to),
            exists(
              db
                .select({ id: reply.id })
                .from(reply)
                .where(
                  and(
                    eq(reply.threadId, mailMessages.threadId),
                    gte(reply.receivedAt, weeks.from),
                    lt(reply.receivedAt, weeks.to),
                    sql`${sender(reply)} in ${own}`,
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(mailMessages.threadId), asc(mailMessages.receivedAt), asc(mailMessages.id)),
      db
        .select({
          id: mailHandledActions.id,
          threadId: mailHandledActions.threadId,
          subject: mailThreads.subject,
          handledAt: mailHandledActions.handledAt,
          undoneAt: mailHandledActions.undoneAt,
        })
        .from(mailHandledActions)
        .innerJoin(mailThreads, eq(mailThreads.id, mailHandledActions.threadId))
        .where(
          and(
            eq(mailHandledActions.userId, userId),
            eq(mailHandledActions.kind, "archived"),
            lt(mailHandledActions.handledAt, weeks.to),
            or(
              gte(mailHandledActions.handledAt, weeks.from),
              gte(mailHandledActions.undoneAt, weeks.from),
            ),
          ),
        ),
      // Mail a rule files leaves no record of the day, but taking it back does.
      db
        .select({
          id: mailRuleOverrides.threadId,
          subject: mailThreads.subject,
          keptAt: mailRuleOverrides.keptAt,
        })
        .from(mailRuleOverrides)
        .innerJoin(mailThreads, eq(mailThreads.id, mailRuleOverrides.threadId))
        .where(and(eq(mailRuleOverrides.userId, userId), lt(mailRuleOverrides.keptAt, weeks.to))),
      db
        .select({ first: min(mailThreads.receivedAt) })
        .from(mailThreads)
        .where(eq(mailThreads.userId, userId)),
      db
        .select({ first: min(mailHandledActions.handledAt) })
        .from(mailHandledActions)
        .where(eq(mailHandledActions.userId, userId)),
    ]);
    const found = {
      reply_hours: weekly(weeks, firstMail?.first),
      filed: weekly(weeks, firstHandled?.first),
      moved_back: weekly(
        weeks,
        [firstHandled?.first, ...kept.map(({ keptAt }) => keptAt)]
          .filter((at) => at instanceof Date)
          .sort((a, b) => a.getTime() - b.getTime())[0],
      ),
    };
    let thread = "";
    let waiting: Date | null = null;
    for (const message of messages) {
      if (message.threadId !== thread) {
        thread = message.threadId;
        waiting = null;
      }
      if (!addresses.has(message.sender)) {
        if (!automated.test(message.sender.split("@")[0] as string)) waiting ??= message.at;
        continue;
      }
      if (!waiting) continue;
      const entry: Entry = {
        id: message.id,
        title: message.subject,
        at: message.at,
        path: `/mail?thread=${message.threadId}`,
        amount: (message.at.getTime() - waiting.getTime()) / 3_600_000,
      };
      waiting = null;
      found.reply_hours[weekOf(weeks, message.at)]?.push(entry);
    }
    for (const action of handled) {
      const entry = {
        id: action.id,
        title: action.subject,
        at: action.handledAt,
        path: `/mail?thread=${action.threadId}`,
        amount: 1,
      };
      found.filed[weekOf(weeks, action.handledAt)]?.push(entry);
      if (action.undoneAt)
        found.moved_back[weekOf(weeks, action.undoneAt)]?.push({ ...entry, at: action.undoneAt });
    }
    for (const { id, subject, keptAt } of kept)
      found.moved_back[weekOf(weeks, keptAt)]?.push({
        id,
        title: subject,
        at: keptAt,
        path: `/mail?thread=${id}`,
        amount: 1,
      });
    return found;
  }

  async function calendar({ userId }: Principal, weeks: Weeks): Promise<Found> {
    const [own, listed] = await Promise.all([
      ownAddresses(userId),
      listEvents(userId, { from: weeks.from.toISOString(), to: weeks.to.toISOString() }),
    ]);
    const isOwn = (email: string) => own.has(email.trim().toLowerCase());
    const events = listed
      .filter(
        (event) =>
          !event.allDay &&
          !event.blockSourceEventId &&
          event.status !== "cancelled" &&
          event.transparency !== "free" &&
          !event.attendees?.some(({ email, response }) => response === "declined" && isOwn(email)),
      )
      .map((event) => ({
        event,
        from: Date.parse(event.startsAt),
        to: Date.parse(event.endsAt),
        people: event.attendees?.some(({ email }) => !isOwn(email)) ?? false,
      }))
      .filter(({ from, to }) => to - from <= longestEventMs)
      .sort((a, b) => a.from - b.from || a.event.id.localeCompare(b.event.id));
    const titles = new Map<string, number>();
    for (const { event } of events) titles.set(event.title, (titles.get(event.title) ?? 0) + 1);
    // "Work on music" every evening is the person's own prompt: it fills no evening and can't clash.
    const plans = events.filter(
      ({ event, people }) =>
        people ||
        event.location ||
        event.conferenceUrl ||
        (!event.recurrence.length && (titles.get(event.title) as number) < 3),
    );
    const first = events[0] ? new Date(events[0].from) : null;
    const began = first ? weekOf(weeks, first) : weeks.starts.length;
    const lists = () =>
      weeks.starts.map((_, index): Entry[] | null => (index >= began ? [] : null));
    const found = { people_hours: lists(), evenings_free: lists(), clashes: lists() };
    const entry = ({ event, from }: (typeof events)[number]): Entry => ({
      id: event.id,
      title: event.title,
      at: new Date(from),
      path: `/calendar?event=${encodeURIComponent(event.id)}`,
      amount: 1,
    });
    const startOf = (week: number) =>
      instant(addDays(weeks.starts[0] as string, week * 7), 0, weeks.timeZone).getTime();
    let met = Number.NEGATIVE_INFINITY;
    for (const item of events.filter(({ people }) => people)) {
      // Two meetings at once are one stretch of time with people.
      const from = Math.max(item.from, met);
      met = Math.max(met, item.to);
      const firstWeek = weekOf(weeks, new Date(item.from));
      // One that runs past midnight on Sunday is part of both weeks.
      for (const week of new Set([firstWeek, weekOf(weeks, new Date(item.to - 1))])) {
        const time = Math.min(item.to, startOf(week + 1)) - Math.max(from, startOf(week));
        found.people_hours[week]?.push({ ...entry(item), amount: Math.max(0, time) / 3_600_000 });
      }
    }
    for (const [index, item] of plans.entries()) {
      const clash = plans.slice(index + 1).find(({ from }) => from < item.to);
      if (clash)
        found.clashes[weekOf(weeks, new Date(item.from))]?.push({
          ...entry(item),
          title: `${item.event.title} and ${clash.event.title}`,
        });
    }
    weeks.starts.forEach((start, index) => {
      for (let day = 0; day < 7; day += 1) {
        const date = addDays(start, day);
        const from = instant(date, eveningStart, weeks.timeZone);
        const to = instant(date, eveningEnd, weeks.timeZone).getTime();
        const busy = covered(
          plans
            .filter((plan) => plan.from < to && plan.to > from.getTime())
            .map((plan) => ({
              from: Math.max(plan.from, from.getTime()),
              to: Math.min(plan.to, to),
            })),
        );
        if (busy < eveningBusyMs)
          found.evenings_free[index]?.push({
            id: date,
            title: formatDateOnly(date, { weekday: "long", month: "long", day: "numeric" }),
            at: from,
            path: null,
            amount: 1,
          });
      }
    });
    return found;
  }

  async function notes(principal: Principal, weeks: Weeks): Promise<Found> {
    const visible = and(
      visiblePages(principal),
      eq(notePages.template, false),
      isNull(notePages.trashedAt),
      eq(notePages.kind, "page"),
    );
    const [[begun], pages, edits] = await Promise.all([
      db
        .select({ first: min(notePages.createdAt) })
        .from(notePages)
        .where(visible),
      db
        .select({ id: notePages.id, title: notePages.title, at: notePages.createdAt })
        .from(notePages)
        .where(
          and(visible, gte(notePages.createdAt, weeks.from), lt(notePages.createdAt, weeks.to)),
        ),
      // A version is saved when the page is next changed, so its date is the day of that change.
      db
        .select({
          id: notePages.id,
          title: notePages.title,
          createdAt: notePages.createdAt,
          at: noteVersions.createdAt,
          by: sql<string>`coalesce((select next.edited_by from note_versions next where next.page_id = ${noteVersions.pageId} and next.revision > ${noteVersions.revision} order by next.revision limit 1), ${notePages.editedBy})`,
        })
        .from(noteVersions)
        .innerJoin(notePages, eq(notePages.id, noteVersions.pageId))
        .where(
          and(
            visible,
            gte(noteVersions.createdAt, weeks.from),
            lt(noteVersions.createdAt, weeks.to),
          ),
        )
        .orderBy(asc(noteVersions.createdAt)),
    ]);
    const found = { written: weekly(weeks, begun?.first), returned: weekly(weeks, begun?.first) };
    const entry = (row: { id: string; title: string; at: Date }): Entry => ({
      id: row.id,
      title: row.title || "Untitled",
      at: row.at,
      path: `/notes/page?id=${row.id}`,
      amount: 1,
    });
    for (const page of pages) found.written[weekOf(weeks, page.at)]?.push(entry(page));
    for (const edit of edits) {
      const week = weekOf(weeks, edit.at);
      const list = found.returned[week];
      if (
        edit.by === "user" &&
        weekOf(weeks, edit.createdAt) < week &&
        !list?.some(({ id }) => id === edit.id)
      )
        list?.push(entry(edit));
    }
    return found;
  }

  async function weeksFor(userId: string) {
    const [owner] = await db
      .select({ timeZone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Account not found.");
    const { timeZone } = owner;
    const today = dateIn(timeZone, now());
    const starts = progressWeeks(today);
    const weeks: Weeks = {
      starts,
      timeZone,
      from: instant(starts[0] as string, 0, timeZone),
      to: instant(addDays(starts.at(-1) as string, 7), 0, timeZone),
    };
    return { today, weeks };
  }

  const loaders = { tasks, mail, calendar, notes };

  async function resting(userId: string, workspace: ProgressWorkspace, today: string) {
    if (workspace === "notes") return new Set<ProgressSuggestion["kind"]>();
    const rows = await db
      .select({ id: workspaceDecisionDeferrals.id })
      .from(workspaceDecisionDeferrals)
      .where(
        and(
          eq(workspaceDecisionDeferrals.userId, userId),
          eq(workspaceDecisionDeferrals.workspace, workspace),
          gt(workspaceDecisionDeferrals.planningDate, addDays(today, -PROGRESS_REST_DAYS)),
        ),
      );
    const ids = new Set(rows.map(({ id }) => id));
    return new Set(
      (Object.keys(restIds) as ProgressSuggestion["kind"][]).filter((kind) =>
        ids.has(restIds[kind].id),
      ),
    );
  }

  async function one(
    principal: Principal,
    workspace: ProgressWorkspace,
    { today, weeks }: Awaited<ReturnType<typeof weeksFor>>,
  ): Promise<WorkspaceProgress> {
    const { userId, scopes } = principal;
    const rests = resting(userId, workspace, today);
    if (workspace === "finances") {
      const { history, months: all } = await months.read(userId);
      const thisMonth = today.slice(0, 7);
      // A month still settling has no number yet, and one with a gap never gets one.
      const done = all.filter(({ month, state }) => month < thisMonth && state !== "settling");
      // Until the bank has sent its history, a finished month can still change.
      const totals = (key: "keptCents" | "outCents") =>
        done.map((month) =>
          month.state === "finished" && !history.loading ? (month.totals?.[key] ?? null) : null,
        );
      return workspaceProgress({
        workspace,
        periods: done.map(({ month }) => `${month}-01`),
        series: { kept: totals("keptCents"), spent: totals("outCents") },
        resting: await rests,
      });
    }
    const isTasks = workspace === "tasks";
    const [found, rested, tracked, counted] = await Promise.all([
      loaders[workspace](principal, weeks),
      rests,
      isTasks && scopes.has("tracking:read") ? habitWeeks(principal, weeks) : null,
      isTasks && scopes.has("goals:read") ? goalCounts(principal, today) : null,
    ]);
    const series = Object.fromEntries(
      Object.entries(found).map(([key, lists]) => [
        key,
        lists.map((list) =>
          list === null
            ? null
            : key === "reply_hours"
              ? middle(list.map(({ amount }) => amount))
              : list.reduce((total, { amount }) => total + amount, 0),
        ),
      ]),
    );
    return workspaceProgress({
      workspace,
      periods: weeks.starts,
      series,
      habits: tracked,
      goals: counted,
      resting: rested,
    });
  }

  return {
    async overview(
      principal: Principal,
      onFailure: (workspace: ProgressWorkspace, error: unknown) => void = () => {},
    ): Promise<ProgressOverview> {
      const at = now();
      const range = await weeksFor(principal.userId);
      const missing: ProgressOverview["missing"] = [];
      const read = await Promise.all(
        progressWorkspaces.map(async (workspace) => {
          if (!principal.scopes.has(progressScopes[workspace])) {
            missing.push({ workspace, reason: "withheld" });
            return [];
          }
          try {
            return [await one(principal, workspace, range)];
          } catch (error) {
            // One workspace that can't be read never hides the other four.
            onFailure(workspace, error);
            missing.push({ workspace, reason: "unavailable" });
            return [];
          }
        }),
      );
      return progressOverview({
        asOf: isoDateTimeSchema.parse(at.toISOString()),
        timeZone: range.weeks.timeZone,
        workspaces: read.flat(),
        missing,
      });
    },

    async workspace(principal: Principal, workspace: ProgressWorkspace) {
      return one(principal, workspace, await weeksFor(principal.userId));
    },

    /** The things behind one number in one week, newest first. */
    async records(
      principal: Principal,
      workspace: Exclude<ProgressWorkspace, "finances">,
      measure: ProgressMeasureKey,
      period: string,
    ): Promise<ProgressRecords> {
      const { weeks } = await weeksFor(principal.userId);
      const list = (await loaders[workspace](principal, weeks))[measure]?.[
        weeks.starts.indexOf(period)
      ];
      if (!list) throw new AppError("not_found", "Nothing is recorded for that week.");
      return {
        total: list.length,
        records: [...list]
          .sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id))
          .slice(0, recordLimit)
          .map(({ id, title, at, path }) => ({ id, title, at: at.toISOString(), path })),
      };
    },

    /** "Not now", and taking it back. */
    async rest(userId: string, kind: ProgressSuggestion["kind"], rests: boolean) {
      const { workspace, id } = restIds[kind];
      const { today } = await weeksFor(userId);
      const key = { userId, workspace, id };
      if (rests)
        await db
          .insert(workspaceDecisionDeferrals)
          .values({ ...key, revision: kind, planningDate: today })
          .onConflictDoUpdate({
            target: [
              workspaceDecisionDeferrals.userId,
              workspaceDecisionDeferrals.workspace,
              workspaceDecisionDeferrals.id,
            ],
            set: { planningDate: today },
          });
      else
        await db
          .delete(workspaceDecisionDeferrals)
          .where(
            and(
              eq(workspaceDecisionDeferrals.userId, userId),
              eq(workspaceDecisionDeferrals.workspace, workspace),
              eq(workspaceDecisionDeferrals.id, id),
            ),
          );
    },
  };
}

function instant(date: string, minutes: number, timeZone: string) {
  return localDateTimeToUtc(parseLocalDate(date), minutes, timeZone);
}
