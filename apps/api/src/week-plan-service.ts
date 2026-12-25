import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  projectMembers,
  workspaceScheduleProposals as proposals,
  reminders,
  todayDashboardSettings,
  users,
  weekPlans,
} from "@personal-os/database";
import {
  addLocalDays,
  isCoordinatorHostScopeSet,
  localDateAt,
  localDateRange,
  localDateTimeToUtc,
  type PrepareWeekPlanInput,
  parseLocalDate,
  type ScheduleProposal,
  type SkipWeekPlanInput,
  WEEK_PLAN_CARD_LIMIT,
  type WeekPlan,
  type WeekPlanCard,
  type WeekPlanLeftOut,
  type WeekPlanSuggestion,
  type WeekTaskPicks,
  weekPlanIsDue,
  weekPlanMonday,
} from "@personal-os/domain";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { readCalendarAvailability } from "./calendar-availability.js";
import { generation } from "./calendar-repair.js";
import { calendarWeekCandidates, type Picks } from "./calendar-week.js";
import { activeCoordinator } from "./coordinator-grant.js";
import { AppError } from "./errors.js";
import {
  listPendingScheduleProposals,
  lockPersonalScheduleTask,
} from "./routes/schedule-proposals.js";
import { eligibleWeekTasks } from "./task-eligibility.js";
import type { Principal } from "./types.js";

type MutationContext = { principal: Principal; requestId: string };
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Interval = { from: Date; to: Date };

/** Most tasks one plan considers. The rest stay in Tasks; a week never asks about more than seven. */
const PICK_LIMIT = 15;
/** Read past ineligible rows (archived Lists, declined this week) before giving up on fifteen. */
const RULE_SCAN_LIMIT = 60;
/**
 * How long a task with no estimate occupies when something else already gave it a time. It only
 * keeps the plan from stacking a card on top of it. It is never shown and never becomes a card.
 */
const UNKNOWN_LENGTH_MINUTES = 30;

type PlanPick = Picks["picks"][number] & { title: string; reason: string };
type PlanBatch = { source: WeekPlan["pickedBy"]; picks: PlanPick[] };
type Range = Interval & { userId: string; now: Date; weekOf: string; zone: string };
type Refinement = NonNullable<PrepareWeekPlanInput["picks"]>;
type Computed = { plan: WeekPlan; candidates: Map<string, PlanPick> };

/**
 * The Sunday plan. Tasks supplies what (the Tasks agent's picks, or due dates and priority when
 * there are none), Calendar supplies when, and this service turns the result into at most seven
 * yes/no cards using at most half of the week's free time. It writes only its own cards: a task
 * gets a time when the person says yes, through the same decision every other schedule change uses.
 */
export function createWeekPlanService({
  db,
  now,
  weekPicks,
}: {
  db: Database;
  now: () => Date;
  /** The Tasks agent's picks for exactly this week, rechecked against each task as it is now. */
  weekPicks: (userId: string, weekOf: string) => Promise<WeekTaskPicks | null>;
}) {
  /** Only the person's own tasks: a card cannot yet settle a time for someone else's Project. */
  const personalTask = (userId: string) =>
    and(
      eq(reminders.userId, userId),
      eq(reminders.kind, "task"),
      eq(sql`coalesce(${reminders.assigneeUserId}, ${reminders.userId})`, userId),
      sql`NOT EXISTS (SELECT 1 FROM ${projectMembers}
        WHERE ${projectMembers.projectId} = ${reminders.taskProjectId}
          AND ${projectMembers.state} = 'active')`,
    );

  async function agentPicks(tx: Tx, { userId, weekOf }: Range): Promise<PlanBatch | null> {
    const batch = await weekPicks(userId, weekOf);
    if (!batch?.picks.length) return null;
    const personal = await tx
      .select({ id: reminders.id })
      .from(reminders)
      .where(
        and(
          personalTask(userId),
          inArray(
            reminders.id,
            batch.picks.map((pick) => pick.taskId),
          ),
        ),
      );
    const own = new Set(personal.map((task) => task.id));
    const picks = batch.picks.filter((pick) => own.has(pick.taskId));
    return picks.length ? { source: "tasks_agent", picks } : null;
  }

  /** nohmi's fixed order, so a plan needs no agent: due this week, high priority, due later, oldest. */
  async function rulePicks(tx: Tx, range: Range): Promise<PlanBatch> {
    const { userId, to, weekOf, zone } = range;
    const rows = await tx
      .select({ id: reminders.id, createdAt: reminders.createdAt })
      .from(reminders)
      .where(
        and(
          personalTask(userId),
          eq(reminders.taskLifecycle, "open"),
          isNull(reminders.deletedAt),
          isNull(reminders.scheduledAt),
          // The person already chose a day for these.
          isNull(reminders.taskWorkDay),
        ),
      )
      .orderBy(
        sql`CASE WHEN ${reminders.dueAt} < ${to.toISOString()}::timestamptz THEN 0
          WHEN ${reminders.priority} = 'high' THEN 1
          WHEN ${reminders.dueAt} IS NOT NULL THEN 2
          WHEN ${reminders.priority} = 'medium' THEN 3 ELSE 4 END`,
        sql`${reminders.dueAt} ASC NULLS LAST`,
        asc(reminders.createdAt),
        asc(reminders.id),
      )
      .limit(RULE_SCAN_LIMIT);
    const eligible = new Map(
      (
        await eligibleWeekTasks(
          tx,
          userId,
          weekOf,
          rows.map((row) => row.id),
        )
      ).map((task) => [task.id, task]),
    );
    const picks: PlanPick[] = [];
    for (const row of rows) {
      const task = eligible.get(row.id);
      if (!task || picks.length === PICK_LIMIT) continue;
      picks.push({
        taskId: task.id,
        taskRevision: task.taskRevision,
        readinessRevision: task.readinessRevision,
        title: task.title,
        reason: ruleReason(task, row.createdAt, range, zone),
        dueAt: task.dueAt?.toISOString() ?? null,
        scheduledAt: null,
        estimateMinutes: task.estimateMinutes,
      });
    }
    return { source: "due_and_priority", picks };
  }

  /** Every card this week's plan has asked, with unanswered ones only while they still hold. */
  async function weekCards(tx: Tx, { userId, now: at, weekOf }: Range): Promise<WeekPlanCard[]> {
    const pending = (await listPendingScheduleProposals(tx, userId, "tasks", at)).filter(
      (card) => card.weekOf === weekOf,
    );
    const answered = await tx
      .select({ proposal: proposals.proposal, status: proposals.status })
      .from(proposals)
      .where(
        and(
          eq(proposals.userId, userId),
          eq(proposals.workspace, "tasks"),
          inArray(proposals.status, ["accepted", "declined"]),
          sql`${proposals.proposal}->>'weekOf' = ${weekOf}`,
        ),
      );
    return [...pending, ...answered.map((row) => ({ ...row.proposal, status: row.status }))]
      .flatMap((card): WeekPlanCard[] =>
        card.endsAt && card.status !== "stale"
          ? [
              {
                id: card.id,
                decisionRevision: generation(card),
                status: card.status,
                taskId: card.sourceId,
                title: card.title,
                reason: card.reason,
                startsAt: card.scheduledAt,
                endsAt: card.endsAt,
              },
            ]
          : [],
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
  }

  /** Time tasks already hold this week. Calendar only knows events. */
  async function scheduledTasks(tx: Tx, { userId, from, to }: Range) {
    const rows = await tx
      .select({
        id: reminders.id,
        scheduledAt: reminders.scheduledAt,
        estimate: reminders.estimateMinutes,
      })
      .from(reminders)
      .where(
        and(
          personalTask(userId),
          eq(reminders.taskLifecycle, "open"),
          isNull(reminders.deletedAt),
          isNotNull(reminders.scheduledAt),
          // A long task can start the evening before.
          gte(reminders.scheduledAt, new Date(from.getTime() - 86_400_000)),
          lt(reminders.scheduledAt, to),
        ),
      );
    return rows.flatMap((row) =>
      row.scheduledAt
        ? [{ id: row.id, ...spanFrom(row.scheduledAt, row.estimate ?? UNKNOWN_LENGTH_MINUTES) }]
        : [],
    );
  }

  async function compute(
    tx: Tx,
    userId: string,
    weekOf: string | undefined,
    refinement?: Refinement,
  ): Promise<Computed> {
    const at = now();
    const [owner] = await tx
      .select({
        zone: users.planningTimezone,
        workdayStart: users.workdayStartMinute,
        automatic: todayDashboardSettings.weekPlanAutomatic,
      })
      .from(users)
      .leftJoin(todayDashboardSettings, eq(todayDashboardSettings.userId, users.id))
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Account unavailable.");
    const { zone } = owner;
    const today = localDateAt(at, zone);
    const current = weekPlanMonday(today);
    const week = weekOf ?? current;
    const monday = parseLocalDate(week);
    const local = localDateRange(monday, addLocalDays(monday, 7), zone);
    const range: Range = {
      userId,
      now: at,
      weekOf: week,
      zone,
      from: new Date(local.from),
      to: new Date(local.to),
    };
    const [row] = await tx
      .select()
      .from(weekPlans)
      .where(and(eq(weekPlans.userId, userId), eq(weekPlans.weekOf, week)));
    const batch = (await agentPicks(tx, range)) ?? (await rulePicks(tx, range));
    const cards = await weekCards(tx, range);
    const picks = refine(batch.picks, refinement);
    const byTask = new Map(picks.map((pick) => [pick.taskId, pick]));
    const waiting = cards.filter((card) => card.status === "pending");
    // Undo or a moved task can put two answers on the same minutes. Count those minutes once.
    const held = waiting.filter(
      (card, index) => !waiting.slice(0, index).some((other) => overlaps(card, other)),
    );
    const result = await calendarWeekCandidates(
      {
        userId,
        now: at,
        zone,
        weekOf: week,
        // The route already required both reads; skipping is decided below, not here.
        scopes: new Set(["calendar:read", "tasks:read"]),
        optedIn: true,
        skippedWeeks: [],
      },
      {
        currentPicks: async () => ({
          weekOf: week,
          // The fixed order has no saved batch, so the pass identifies itself by its week.
          pickId: stableId([userId, week, "week-plan"]),
          pickRevision: 1,
          pickedAt: at.toISOString(),
          picks: picks
            .filter((pick) => !waiting.some((card) => card.taskId === pick.taskId))
            .map((pick) => ({
              taskId: pick.taskId,
              taskRevision: pick.taskRevision,
              // Tasks stores no prerequisites, so every eligible task is ready.
              readinessRevision: pick.readinessRevision ?? 1,
              estimateMinutes: pick.estimateMinutes,
              scheduledAt: null,
              // A deadline that has already gone can't be met, but the work still needs a time.
              dueAt:
                pick.dueAt && Date.parse(pick.dueAt) > Math.max(at.getTime(), range.from.getTime())
                  ? pick.dueAt
                  : null,
            })),
        }),
        capacity: async () => {
          const availability = await readCalendarAvailability(tx, range);
          const tasks = await scheduledTasks(tx, range);
          const accepted = cards.filter(
            (card) =>
              card.status === "accepted" &&
              tasks.some(
                (task) =>
                  task.id === card.taskId && task.from.getTime() === Date.parse(card.startsAt),
              ),
          );
          const mine = new Set(cards.map((card) => card.id));
          // Another agent's unanswered suggestion keeps its time too.
          const others = (await listPendingScheduleProposals(tx, userId, "tasks", at))
            .filter((card) => !mine.has(card.id))
            .map((card) =>
              card.endsAt
                ? { from: new Date(card.scheduledAt), to: new Date(card.endsAt) }
                : spanFrom(new Date(card.scheduledAt), UNKNOWN_LENGTH_MINUTES),
            );
          const taken = [...tasks, ...accepted.map(cardSpan), ...others];
          return {
            userId,
            weekOf: week,
            // Start with the person's day, up to the 20:00 ceiling the week already has.
            ownerWindows: Array.from({ length: 7 }, (_, index) => {
              const day = addLocalDays(monday, index);
              return {
                from: localDateTimeToUtc(day, Math.min(owner.workdayStart, 19 * 60), zone),
                to: localDateTimeToUtc(day, 20 * 60, zone),
              };
            }),
            availability: { ...availability, windows: without(availability.windows, taken) },
            budgetRevision: "current",
            remainingTaskSlots: Math.max(0, WEEK_PLAN_CARD_LIMIT - cards.length),
            reservations: [
              ...accepted
                .filter((card) => !held.some((other) => overlaps(card, other)))
                .map((card) => ({
                  ...cardSpan(card),
                  taskId: card.taskId,
                  weekOf: week,
                  state: "accepted" as const,
                })),
              ...held.map((card) => ({
                ...cardSpan(card),
                taskId: card.taskId,
                weekOf: week,
                state: "waiting" as const,
                cardId: card.id,
              })),
            ],
          };
        },
      },
    );
    if (result.status === "wrong_week")
      throw new AppError("invalid_request", "Plan this week or the week ahead.");
    if (result.status !== "ready" && result.status !== "incomplete")
      throw new AppError("conflict", "Your week changed. Refresh and try again.");
    const ready = result.status === "ready";
    const asked = new Set(cards.map((card) => card.taskId));
    const leftOut = (taskId: string, why: WeekPlanLeftOut["why"]): WeekPlanLeftOut[] => {
      const pick = byTask.get(taskId);
      return pick
        ? [
            {
              taskId,
              taskRevision: pick.taskRevision,
              title: pick.title,
              why,
              estimateMinutes: pick.estimateMinutes,
              dueAt: pick.dueAt,
            },
          ]
        : [];
    };
    const skipped = !!row?.skippedAt;
    const automatic = owner.automatic ?? true;
    return {
      candidates: byTask,
      plan: {
        weekOf: week,
        timezone: zone,
        revision: row?.revision ?? 0,
        skipped,
        automatic,
        due:
          automatic &&
          !skipped &&
          !row?.preparedAt &&
          week === current &&
          weekPlanIsDue(today, localHour(at, zone)),
        prepared:
          row?.preparedAt && row.preparedBy
            ? { at: row.preparedAt.toISOString(), by: row.preparedBy }
            : null,
        pickedBy: batch.source,
        calendarReady: ready,
        cards,
        suggestions: ready
          ? result.candidates.flatMap((slot): WeekPlanSuggestion[] => {
              const pick = byTask.get(slot.taskId);
              return pick
                ? [
                    {
                      taskId: slot.taskId,
                      title: pick.title,
                      reason: pick.reason,
                      startsAt: slot.from.toISOString(),
                      endsAt: slot.to.toISOString(),
                    },
                  ]
                : [];
            })
          : [],
        leftOut: ready
          ? result.missing.flatMap((task) =>
              leftOut(
                task.taskId,
                task.reason === "capacity"
                  ? "week_full"
                  : task.reason === "no_window"
                    ? "no_opening"
                    : "needs_estimate",
              ),
            )
          : picks
              .filter((pick) => !asked.has(pick.taskId))
              .flatMap((pick) => leftOut(pick.taskId, "calendar_unavailable")),
      },
    };
  }

  /** One change to a person's week at a time, so two clients cannot both spend the same seven cards. */
  const locked = <T>(userId: string, work: (tx: Tx) => Promise<T>) =>
    db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`week-plan:${userId}`}, 0))`,
      );
      return work(tx);
    });

  /** A connection that is only the coordinator's. A broader one can also carry the person's chat. */
  const isCoordinator = (principal: Principal) =>
    principal.actorType === "agent" && isCoordinatorHostScopeSet([...principal.scopes]);

  async function save(
    tx: Tx,
    { principal, requestId }: MutationContext,
    plan: WeekPlan,
    action: "prepared" | "skipped" | "resumed",
    values: Partial<Pick<typeof weekPlans.$inferInsert, "preparedAt" | "preparedBy" | "skippedAt">>,
    after: Record<string, unknown> = {},
  ) {
    const [row] = await tx
      .insert(weekPlans)
      .values({ userId: principal.userId, weekOf: plan.weekOf, ...values })
      .onConflictDoUpdate({
        target: [weekPlans.userId, weekPlans.weekOf],
        set: { ...values, revision: sql`${weekPlans.revision} + 1`, updatedAt: now() },
      })
      .returning({ id: weekPlans.id });
    if (!row) throw new AppError("conflict", "Your week changed. Refresh and try again.");
    await tx.insert(auditEvents).values(
      auditValues({
        principal,
        requestId,
        action: `week_plan.${action}`,
        entityType: "week_plan",
        entityId: row.id,
        before: null,
        after: { weekOf: plan.weekOf, ...after },
      }),
    );
  }

  return {
    async read(userId: string, weekOf?: string): Promise<WeekPlan> {
      return db.transaction(async (tx) => (await compute(tx, userId, weekOf)).plan, {
        accessMode: "read only",
        isolationLevel: "repeatable read",
      });
    },

    /**
     * Turn this week's suggestions into cards. The coordinator does it once, when the plan is due;
     * a person, or an agent they are talking to, can do it again after the week changes.
     */
    async prepare(context: MutationContext, input: PrepareWeekPlanInput): Promise<WeekPlan> {
      const { principal } = context;
      const { userId } = principal;
      // On a connection that hosts every agent, naming its schedule is what makes this the
      // coordinator's run. A connection that is only the coordinator's must always name it.
      const coordinator = input.scheduleId !== undefined;
      const agent = principal.actorType === "agent";
      if (coordinator ? !agent : isCoordinator(principal))
        throw new AppError(
          "forbidden",
          "Only the registered coordinator prepares a plan with a schedule.",
        );
      return locked(userId, async (tx) => {
        if (coordinator && !(await activeCoordinator(tx, principal, now(), input.scheduleId)))
          throw new AppError("forbidden", "The nohmi connection is no longer authorized.");
        const before = await compute(tx, userId, input.weekOf);
        // A retried or repeated hourly run finds the week already prepared and asks nothing new.
        if (coordinator && before.plan.prepared) return before.plan;
        if (before.plan.revision !== input.expectedRevision)
          throw new AppError("conflict", "This week’s plan changed. Read it again.");
        if (before.plan.skipped)
          throw new AppError("conflict", "This week is skipped. Resume it before planning.");
        if (coordinator && !before.plan.due)
          throw new AppError("conflict", "This week’s plan isn’t due.");
        if (!before.plan.calendarReady)
          throw new AppError(
            "conflict",
            "A calendar is out of date, so free time can’t be checked. Refresh Calendar and try again.",
          );
        // Nothing to ask yet, usually because no task has a length. Leave the week due, so a later
        // run can ask once the person has said how long something takes.
        if (coordinator && !before.plan.suggestions.length) return before.plan;
        const suggested = new Set(before.plan.suggestions.map((row) => row.taskId));
        if (input.picks?.some((pick) => !suggested.has(pick.taskId)))
          throw new AppError("conflict", "Choose only from the current suggestions.");
        const { plan, candidates } = input.picks
          ? await compute(tx, userId, input.weekOf, input.picks)
          : before;
        // Lock tasks in one order, then recheck each against the revision its time was found for.
        for (const taskId of plan.suggestions.map((row) => row.taskId).sort()) {
          const revision = await lockPersonalScheduleTask(tx, userId, taskId);
          if (revision !== String(candidates.get(taskId)?.taskRevision))
            throw new AppError("conflict", "A task changed. Read the plan again.");
        }
        const at = now();
        const created = plan.suggestions.map((row): ScheduleProposal => {
          const revision = String(candidates.get(row.taskId)?.taskRevision);
          return {
            // One card for each task in each pass. A later pass may reuse a time that went stale.
            id: stableId([userId, plan.weekOf, String(plan.revision), row.taskId]),
            workspace: "tasks",
            sourceId: row.taskId,
            expectedSourceRevision: revision,
            scheduledAt: row.startsAt,
            endsAt: row.endsAt,
            reason: row.reason,
            title: row.title,
            previousAt: null,
            timezone: plan.timezone,
            weekOf: plan.weekOf,
            status: "pending",
          };
        });
        if (created.length)
          await tx
            .insert(proposals)
            .values(
              created.map((proposal, index) => ({
                userId,
                id: proposal.id,
                sourceId: proposal.sourceId,
                workspace: "tasks" as const,
                proposal,
                // The queue shows newest first; keep the plan's own order inside it.
                createdAt: new Date(at.getTime() - index),
              })),
            )
            .onConflictDoNothing();
        await save(
          tx,
          context,
          plan,
          "prepared",
          { preparedAt: at, preparedBy: principal.actorType === "agent" ? "agent" : "person" },
          { cards: created.length },
        );
        return (await compute(tx, userId, input.weekOf)).plan;
      });
    },

    /** Skipping hides the week's unanswered cards. Resuming brings back the ones that still fit. */
    async skip(context: MutationContext, input: SkipWeekPlanInput): Promise<WeekPlan> {
      const { principal } = context;
      if (isCoordinator(principal))
        throw new AppError("forbidden", "Only the person can skip a week.");
      return locked(principal.userId, async (tx) => {
        const { plan } = await compute(tx, principal.userId, input.weekOf);
        // A lost response can be retried: the week already is what was asked for.
        if (plan.skipped === input.skipped) return plan;
        if (plan.revision !== input.expectedRevision)
          throw new AppError("conflict", "This week’s plan changed. Read it again.");
        await save(tx, context, plan, input.skipped ? "skipped" : "resumed", {
          skippedAt: input.skipped ? now() : null,
        });
        return (await compute(tx, principal.userId, input.weekOf)).plan;
      });
    },

    /** Whether the coordinator prepares the plan on Sundays. Planning by hand is unaffected. */
    async setAutomatic(principal: Principal, automatic: boolean): Promise<WeekPlan> {
      if (isCoordinator(principal))
        throw new AppError("forbidden", "Only the person can change this setting.");
      return locked(principal.userId, async (tx) => {
        await tx
          .insert(todayDashboardSettings)
          .values({ userId: principal.userId, weekPlanAutomatic: automatic })
          .onConflictDoUpdate({
            target: todayDashboardSettings.userId,
            set: { weekPlanAutomatic: automatic },
          });
        return (await compute(tx, principal.userId, undefined)).plan;
      });
    },
  };
}

/** The coordinator's order and wording, over the same tasks. */
function refine(picks: PlanPick[], refinement: Refinement | undefined): PlanPick[] {
  if (!refinement) return picks;
  return refinement.flatMap(({ taskId, reason }) => {
    const pick = picks.find((row) => row.taskId === taskId);
    return pick ? [{ ...pick, reason: reason ?? pick.reason }] : [];
  });
}

function ruleReason(
  task: { dueAt: Date | null; priority: "low" | "medium" | "high" },
  createdAt: Date,
  { now: at, to }: Interval & { now: Date },
  zone: string,
) {
  const day = (value: Date, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { ...options, timeZone: zone }).format(value);
  const date = { month: "short", day: "numeric" } as const;
  if (task.dueAt && task.dueAt <= at) return `Was due ${day(task.dueAt, date)}.`;
  if (task.dueAt && task.dueAt < to) return `Due ${day(task.dueAt, { weekday: "long" })}.`;
  if (task.priority === "high") return "High priority.";
  if (task.dueAt) return `Due ${day(task.dueAt, date)}.`;
  return `On your list since ${day(createdAt, date)}.`;
}

const spanFrom = (from: Date, minutes: number): Interval => ({
  from,
  to: new Date(from.getTime() + minutes * 60_000),
});
const overlaps = (a: WeekPlanCard, b: WeekPlanCard) =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;
const cardSpan = (card: WeekPlanCard): Interval => ({
  from: new Date(card.startsAt),
  to: new Date(card.endsAt),
});

/** Free windows with every taken span cut out. */
function without(windows: Interval[], taken: Interval[]): Interval[] {
  return taken.reduce(
    (free, span) =>
      free.flatMap((window) =>
        span.from >= window.to || span.to <= window.from
          ? [window]
          : [
              { from: window.from, to: span.from },
              { from: span.to, to: window.to },
            ].filter((part) => part.to > part.from),
      ),
    windows,
  );
}

function localHour(at: Date, zone: string) {
  return Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(
      at,
    ),
  );
}

function stableId(parts: string[]) {
  const hex = createHash("sha256").update(JSON.stringify(parts)).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
