import {
  type Database,
  financeGoals,
  goalLinks,
  goals,
  habits,
  motives,
  reminders,
  taskProjects,
  trackerDefinitions,
} from "@personal-os/database";
import type { AccessScope, GoalLink, GoalLinkInput, GoalLinkKind } from "@personal-os/domain";
import { and, asc, eq, isNull, ne, type SQL, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Database | Transaction;

/** A link shows nothing the caller could not already read in the record's own workspace. */
const readScopes: Record<GoalLinkKind, AccessScope> = {
  parent: "goals:read",
  project: "tasks:read",
  task: "tasks:read",
  habit: "tracking:read",
  motive: "goals:read",
  finance_goal: "finances:read",
};
const columns = {
  parent: goalLinks.parentGoalId,
  project: goalLinks.projectId,
  task: goalLinks.taskId,
  habit: goalLinks.habitId,
  motive: goalLinks.motiveId,
  finance_goal: goalLinks.financeGoalId,
} as const;
const canRead = (principal: Principal, kind: GoalLinkKind) =>
  principal.scopes.has(readScopes[kind]);
/** Until agents can hold a grant for one, a private habit does not exist for them. */
const visibleHabit = (principal: Principal): SQL | undefined =>
  principal.actorType === "user"
    ? undefined
    : and(
        eq(trackerDefinitions.sensitive, false),
        eq(trackerDefinitions.historicalSensitive, false),
      );
const habitTracker = and(
  eq(trackerDefinitions.userId, habits.userId),
  eq(trackerDefinitions.id, habits.trackerId),
);

/** Every link the caller may see, with today's names. Trashed records drop out until restored. */
export async function readGoalLinks(db: Reader, principal: Principal, goalId?: string) {
  const { userId } = principal;
  const own = and(eq(goalLinks.userId, userId), goalId ? eq(goalLinks.goalId, goalId) : undefined);
  const ordered = [asc(goalLinks.createdAt), asc(goalLinks.id)] as const;
  const base = { goalId: goalLinks.goalId };
  const read = async <T>(kind: GoalLinkKind, query: () => PromiseLike<T[]>) =>
    canRead(principal, kind) ? await query() : [];
  const openTasks = sql<number>`(select count(*)::int from ${reminders} t where t.user_id = ${goalLinks.userId} and t.task_project_id = ${goalLinks.projectId} and t.kind = 'task' and t.deleted_at is null and t.task_lifecycle = 'open')`;
  const completedTasks = sql<number>`(select count(*)::int from ${reminders} t where t.user_id = ${goalLinks.userId} and t.task_project_id = ${goalLinks.projectId} and t.kind = 'task' and t.deleted_at is null and t.task_lifecycle = 'completed')`;
  const parents = await read("parent", () =>
    db
      .select({ ...base, targetId: goals.id, title: goals.title })
      .from(goalLinks)
      .innerJoin(goals, eq(goals.id, goalLinks.parentGoalId))
      .where(own)
      .orderBy(...ordered),
  );
  const projects = await read("project", () =>
    db
      .select({
        ...base,
        targetId: taskProjects.id,
        title: taskProjects.name,
        openTasks,
        completedTasks,
      })
      .from(goalLinks)
      .innerJoin(taskProjects, eq(taskProjects.id, goalLinks.projectId))
      .where(and(own, isNull(taskProjects.deletedAt)))
      .orderBy(...ordered),
  );
  const tasks = await read("task", () =>
    db
      .select({
        ...base,
        targetId: reminders.id,
        title: reminders.title,
        completed: sql<boolean>`${reminders.taskLifecycle} = 'completed'`,
      })
      .from(goalLinks)
      .innerJoin(reminders, eq(reminders.id, goalLinks.taskId))
      .where(and(own, isNull(reminders.deletedAt)))
      .orderBy(...ordered),
  );
  const linkedHabits = await read("habit", () =>
    db
      .select({ ...base, targetId: habits.id, title: habits.name })
      .from(goalLinks)
      .innerJoin(habits, eq(habits.id, goalLinks.habitId))
      .innerJoin(trackerDefinitions, habitTracker)
      .where(and(own, visibleHabit(principal)))
      .orderBy(...ordered),
  );
  const linkedMotives = await read("motive", () =>
    db
      .select({ ...base, targetId: motives.id, title: motives.title })
      .from(goalLinks)
      .innerJoin(motives, eq(motives.id, goalLinks.motiveId))
      .where(own)
      .orderBy(...ordered),
  );
  const money = await read("finance_goal", () =>
    db
      .select({ ...base, targetId: financeGoals.id, title: financeGoals.name })
      .from(goalLinks)
      .innerJoin(financeGoals, eq(financeGoals.id, goalLinks.financeGoalId))
      .where(and(own, ne(financeGoals.status, "removed")))
      .orderBy(...ordered),
  );
  const byGoal = new Map<string, GoalLink[]>();
  const add = (goal: string, link: GoalLink) =>
    byGoal.set(goal, [...(byGoal.get(goal) ?? []), link]);
  for (const { goalId: goal, ...row } of parents) add(goal, { kind: "parent", ...row });
  for (const { goalId: goal, ...row } of projects) add(goal, { kind: "project", ...row });
  for (const { goalId: goal, ...row } of tasks) add(goal, { kind: "task", ...row });
  for (const { goalId: goal, ...row } of linkedHabits) add(goal, { kind: "habit", ...row });
  for (const { goalId: goal, ...row } of linkedMotives) add(goal, { kind: "motive", ...row });
  for (const { goalId: goal, ...row } of money) add(goal, { kind: "finance_goal", ...row });
  return {
    byGoal,
    complete: (Object.keys(readScopes) as GoalLinkKind[]).every((kind) => canRead(principal, kind)),
  };
}

/** The record must be the owner's, still there, and readable by whoever asks. */
async function requireTarget(
  tx: Transaction,
  principal: Principal,
  { kind, targetId }: GoalLinkInput,
) {
  if (!canRead(principal, kind))
    throw new AppError("forbidden", `This link requires the ${readScopes[kind]} scope.`);
  const { userId } = principal;
  const found = {
    parent: () =>
      tx
        .select({ id: goals.id })
        .from(goals)
        .where(and(eq(goals.userId, userId), eq(goals.id, targetId))),
    project: () =>
      tx
        .select({ id: taskProjects.id })
        .from(taskProjects)
        .where(
          and(
            eq(taskProjects.userId, userId),
            eq(taskProjects.id, targetId),
            isNull(taskProjects.deletedAt),
          ),
        ),
    task: () =>
      tx
        .select({ id: reminders.id })
        .from(reminders)
        .where(
          and(
            eq(reminders.userId, userId),
            eq(reminders.id, targetId),
            eq(reminders.kind, "task"),
            isNull(reminders.deletedAt),
          ),
        ),
    habit: () =>
      tx
        .select({ id: habits.id })
        .from(habits)
        .innerJoin(trackerDefinitions, habitTracker)
        .where(and(eq(habits.userId, userId), eq(habits.id, targetId), visibleHabit(principal))),
    motive: () =>
      tx
        .select({ id: motives.id })
        .from(motives)
        .where(and(eq(motives.userId, userId), eq(motives.id, targetId))),
    finance_goal: () =>
      tx
        .select({ id: financeGoals.id })
        .from(financeGoals)
        .where(
          and(
            eq(financeGoals.userId, userId),
            eq(financeGoals.id, targetId),
            ne(financeGoals.status, "removed"),
          ),
        ),
  }[kind];
  if (!(await found()).length) throw new AppError("not_found", "The record to link was not found.");
}

/** Connects one record. Repeating it changes nothing; a new parent replaces the old one. */
export async function addGoalLink(
  tx: Transaction,
  principal: Principal,
  goalId: string,
  input: GoalLinkInput,
): Promise<boolean> {
  const { userId } = principal;
  await requireTarget(tx, principal, input);
  if (input.kind === "parent") {
    // One owner's parents change one at a time, so two edits cannot close a loop together.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`goal-parents:${userId}`}, 0))`,
    );
    const rows = await tx
      .select({ goalId: goalLinks.goalId, parentId: goalLinks.parentGoalId })
      .from(goalLinks)
      .where(and(eq(goalLinks.userId, userId), sql`${goalLinks.parentGoalId} is not null`));
    const parents = new Map(rows.map((row) => [row.goalId, row.parentId]));
    if (parents.get(goalId) === input.targetId) return false;
    for (let at: string | null | undefined = input.targetId; at; at = parents.get(at)) {
      if (at === goalId)
        throw new AppError("conflict", "A goal can’t be part of itself or of a goal inside it.");
    }
    await tx
      .delete(goalLinks)
      .where(and(eq(goalLinks.goalId, goalId), sql`${goalLinks.parentGoalId} is not null`));
  }
  const target = {
    parent: { parentGoalId: input.targetId },
    project: { projectId: input.targetId },
    task: { taskId: input.targetId },
    habit: { habitId: input.targetId },
    motive: { motiveId: input.targetId },
    finance_goal: { financeGoalId: input.targetId },
  }[input.kind];
  const added = await tx
    .insert(goalLinks)
    .values({ userId, goalId, ...target })
    .onConflictDoNothing()
    .returning({ id: goalLinks.id });
  return added.length > 0;
}

/** Disconnects one record and leaves the record itself alone. */
export async function removeGoalLink(
  tx: Transaction,
  principal: Principal,
  goalId: string,
  { kind, targetId }: GoalLinkInput,
): Promise<boolean> {
  if (!canRead(principal, kind))
    throw new AppError("forbidden", `This link requires the ${readScopes[kind]} scope.`);
  const removed = await tx
    .delete(goalLinks)
    .where(
      and(
        eq(goalLinks.userId, principal.userId),
        eq(goalLinks.goalId, goalId),
        eq(columns[kind], targetId),
      ),
    )
    .returning({ id: goalLinks.id });
  return removed.length > 0;
}
