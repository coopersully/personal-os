import { createHash } from "node:crypto";
import {
  type Database,
  financeGoals,
  goals,
  reminders,
  todayDashboardSettings,
  todayWeeklyReviews,
  users,
} from "@personal-os/database";
import {
  addLocalDays,
  createTaskInputSchema,
  localDateAt,
  localDateRange,
  localDateToIso,
  type WeeklyReview,
} from "@personal-os/domain";
import { and, asc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { createTaskService } from "../task-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

const weeklySources = {
  tasks: "tasks:read",
  reminders: "reminders:read",
  goals: "goals:read",
  financeGoals: "finances:read",
} as const;

type Source = keyof typeof weeklySources;

// Project every field explicitly, including nested records. Stored snapshots may predate
// the current contract or contain fields from sources the reader can no longer access.
function authorizedSnapshot(
  snapshot: WeeklyReview,
  principal: Principal,
  unavailable: ReadonlySet<Source> = new Set(),
): WeeklyReview {
  const commitments = (source: "tasks" | "reminders") => {
    const value = snapshot[source];
    return principal.scopes.has(weeklySources[source]) && value
      ? {
          due: value.due,
          completedByEnd: value.completedByEnd,
          completedDuringWeek: value.completedDuringWeek,
        }
      : null;
  };
  const coverage = (source: Source) =>
    !principal.scopes.has(weeklySources[source])
      ? ("withheld" as const)
      : unavailable.has(source)
        ? ("unavailable" as const)
        : snapshot[source] === null || snapshot[source] === undefined
          ? ("not_recorded" as const)
          : ("included" as const);
  return {
    saved: snapshot.saved,
    periodStart: snapshot.periodStart,
    periodEnd: snapshot.periodEnd,
    timezone: snapshot.timezone,
    observedAt: snapshot.observedAt,
    coverage: {
      tasks: coverage("tasks"),
      reminders: coverage("reminders"),
      goals: coverage("goals"),
      financeGoals: coverage("financeGoals"),
    },
    tasks: commitments("tasks"),
    reminders: commitments("reminders"),
    goals: principal.scopes.has("goals:read")
      ? (snapshot.goals?.map(({ id, title, progress }) => ({ id, title, progress })) ?? null)
      : null,
    financeGoals: principal.scopes.has("finances:read")
      ? (snapshot.financeGoals?.map(({ id, name, targetAmount, currentAmount }) => ({
          id,
          name,
          targetAmount,
          currentAmount,
        })) ?? null)
      : null,
  };
}
export function registerWeeklyReview(
  app: Hono<AppEnv>,
  db: Database,
  now: () => Date,
  tasks: Pick<ReturnType<typeof createTaskService>, "create">,
) {
  async function read(principal: Principal, save: boolean, history?: string, sources?: "tasks") {
    if (sources === "tasks") {
      if (principal.actorType !== "user")
        throw new AppError("forbidden", "Only a person can select Tasks-only review sources.");
      // Selection narrows source access for creation and replay of an existing week.
      principal = {
        ...principal,
        scopes: new Set(
          [...principal.scopes].filter(
            (scope) =>
              !Object.values(weeklySources).some(
                (source) => source === scope && source !== "tasks:read",
              ),
          ),
        ),
      };
    }
    return db.transaction(async (tx) => {
      const { userId, scopes } = principal;
      const [user] = await tx
        .select({ zone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId))
        .for(save ? "update" : "share");
      if (!user) throw new AppError("not_found", "Account unavailable.");
      if (save && principal.actorType !== "user") {
        const [preference] = await tx
          .select({ enabled: todayDashboardSettings.weeklyReviewEnabled })
          .from(todayDashboardSettings)
          .where(eq(todayDashboardSettings.userId, userId));
        if (preference?.enabled === false)
          throw new AppError("conflict", "Sunday check-ins are turned off.");
      }
      const observed = now();
      const day = localDateAt(observed, user.zone);
      const weekday = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
      const end = addLocalDays(day, -weekday);
      const start = addLocalDays(end, -7);
      const periodStart = localDateToIso(start);
      const [saved] = await tx
        .select()
        .from(todayWeeklyReviews)
        .where(
          and(
            eq(todayWeeklyReviews.userId, userId),
            eq(todayWeeklyReviews.periodStart, history ?? periodStart),
          ),
        );
      if (saved) {
        const snapshot = { ...saved.snapshot, saved: true };
        const unavailable = new Set<Source>();
        // Current source existence is a disclosure condition. Paused/completed records
        // retain historical meaning; hard deletion and Finance removal do not.
        // Batch by source, after scope checks, and withhold an incomplete summary.
        if (scopes.has("goals:read") && snapshot.goals?.length) {
          const rows = await tx
            .select({ id: goals.id })
            .from(goals)
            .where(
              and(
                eq(goals.userId, userId),
                inArray(
                  goals.id,
                  snapshot.goals.map((goal) => goal.id),
                ),
              ),
            );
          if (rows.length !== snapshot.goals.length) {
            snapshot.goals = null;
            unavailable.add("goals");
          }
        }
        if (scopes.has("finances:read") && snapshot.financeGoals?.length) {
          const rows = await tx
            .select({ id: financeGoals.id })
            .from(financeGoals)
            .where(
              and(
                eq(financeGoals.userId, userId),
                ne(financeGoals.status, "removed"),
                inArray(
                  financeGoals.id,
                  snapshot.financeGoals.map((goal) => goal.id),
                ),
              ),
            );
          if (rows.length !== snapshot.financeGoals.length) {
            snapshot.financeGoals = null;
            unavailable.add("financeGoals");
          }
        }
        return authorizedSnapshot(snapshot, principal, unavailable);
      }
      if (history && history !== periodStart)
        throw new AppError("not_found", "No saved check-in for this week.");
      if (
        save &&
        (sources === "tasks"
          ? !scopes.has("tasks:read")
          : !Object.values(weeklySources).every((scope) => scopes.has(scope)))
      )
        throw new AppError("forbidden", "Saving a check-in requires access to its sources.");
      const range = localDateRange(start, end, user.zone);
      const from = new Date(range.from),
        to = new Date(range.to);
      async function commitments(kind: "task" | "reminder") {
        const due = and(gte(reminders.dueAt, from), lt(reminders.dueAt, to));
        const completed = and(gte(reminders.completedAt, from), lt(reminders.completedAt, to));
        const [counts] = await tx
          .select({
            due: sql<number>`count(*) filter (where ${due})`.mapWith(Number),
            completedByEnd:
              sql<number>`count(*) filter (where ${due} and ${reminders.completedAt} < ${to})`.mapWith(
                Number,
              ),
            completedDuringWeek: sql<number>`count(*) filter (where ${completed})`.mapWith(Number),
          })
          .from(reminders)
          .where(
            and(
              eq(reminders.userId, userId),
              eq(reminders.kind, kind),
              ne(reminders.status, "cancelled"),
              isNull(reminders.deletedAt),
              or(due, completed),
            ),
          );
        return counts!;
      }
      const snapshot: WeeklyReview = {
        saved: save,
        periodStart,
        periodEnd: localDateToIso(addLocalDays(end, -1)),
        timezone: user.zone,
        observedAt: observed.toISOString(),
        tasks: scopes.has("tasks:read") ? await commitments("task") : null,
        reminders: scopes.has("reminders:read") ? await commitments("reminder") : null,
        goals: scopes.has("goals:read")
          ? await tx
              .select({
                id: goals.id,
                title: goals.title,
                progress: goals.progress,
              })
              .from(goals)
              .where(and(eq(goals.userId, userId), eq(goals.status, "active")))
              .orderBy(asc(goals.id))
          : null,
        financeGoals: scopes.has("finances:read")
          ? await tx
              .select({
                id: financeGoals.id,
                name: financeGoals.name,
                targetAmount: financeGoals.targetAmount,
                currentAmount: financeGoals.currentAmount,
              })
              .from(financeGoals)
              .where(and(eq(financeGoals.userId, userId), eq(financeGoals.status, "active")))
              .orderBy(asc(financeGoals.id))
          : null,
      };
      const projected = authorizedSnapshot(snapshot, principal);
      // Keep the persisted payload compatible with readers predating allowlisting.
      // Coverage is projected only; evidence storage waits for that reader baseline.
      if (save) await tx.insert(todayWeeklyReviews).values({ userId, periodStart, snapshot });
      return projected;
    });
  }
  app.post(
    "/v1/today/weekly-review/carry-forward",
    requireHuman,
    requireScope("today:read"),
    requireScope("tasks:write"),
    async (c) => {
      const input = await parseBody(
        c,
        z.object({ periodStart: z.iso.date(), kind: z.enum(["tasks", "reminders"]) }).strict(),
      );
      const principal = c.get("principal");
      const snapshot = await read(principal, false, input.periodStart);
      if (!snapshot.saved) throw new AppError("conflict", "Save the weekly check-in first.");
      const group = snapshot[input.kind];
      if (!group || group.due <= group.completedByEnd)
        throw new AppError("conflict", "There are no unfinished commitments in this check-in.");
      const hash = createHash("sha256")
        .update([principal.userId, input.periodStart, input.kind, "weekly-follow-up"].join("/"))
        .digest("hex");
      const idempotencyKey = [
        hash.slice(0, 8),
        hash.slice(8, 12),
        "5" + hash.slice(13, 16),
        "a" + hash.slice(17, 20),
        hash.slice(20, 32),
      ].join("-");
      const task = await tasks.create(
        createTaskInputSchema.parse({
          title: "Review unfinished " + input.kind + " from " + snapshot.periodStart,
          notes:
            group.due -
            group.completedByEnd +
            " commitments remained unfinished at the end of " +
            snapshot.periodEnd +
            ".",
          idempotencyKey,
        }),
        { principal, requestId: c.get("requestId") },
      );
      return c.json({ task });
    },
  );
  app.get("/v1/today/weekly-review", requireScope("today:read"), async (c) =>
    c.json(
      await read(
        c.get("principal"),
        false,
        z.iso.date().optional().parse(c.req.query("periodStart")),
      ),
    ),
  );
  app.post(
    "/v1/today/weekly-review",
    requireScope("today:read"),
    requireScope("today:publish"),
    async (c) => {
      if (c.req.queries("sources") !== undefined)
        throw new AppError("invalid_request", "Use the Tasks-only review endpoint.");
      return c.json(await read(c.get("principal"), true));
    },
  );
  // Old servers have no handler for this path: a newer client fails closed with 404.
  app.post(
    "/v1/today/weekly-review/tasks",
    requireHuman,
    requireScope("today:read"),
    requireScope("today:publish"),
    requireScope("tasks:read"),
    async (c) => {
      if (c.req.queries("sources") !== undefined)
        throw new AppError("invalid_request", "Source query selection is unsupported.");
      return c.json(await read(c.get("principal"), true, undefined, "tasks"));
    },
  );
}
