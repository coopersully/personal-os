import {
  type Database,
  managedMailProfiles,
  workspaceScheduleProposals as proposals,
  reminders,
  taskSuggestions as suggestions,
} from "@personal-os/database";
import { taskSuggestionLimit } from "@personal-os/domain";
import { and, eq, isNull, sql } from "drizzle-orm";
import { AppError } from "../errors.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const currentTaskSchedule = sql<boolean>`EXISTS (
    SELECT 1 FROM ${reminders} r WHERE r.id=${proposals}.source_id AND r.user_id=${proposals}.user_id
    AND r.kind='task' AND r.deleted_at IS NULL AND r.task_lifecycle='open'
    AND r.task_revision::text = ${proposals}.proposal->>'expectedSourceRevision')`;
// A stale card is current only while its task is open and unchanged since it was proposed.
export const currentSuggestion = sql<boolean>`(${suggestions.kind} = 'create' OR EXISTS (
    SELECT 1 FROM ${reminders} r WHERE r.id=${suggestions.taskId} AND r.user_id=${suggestions.userId}
    AND r.kind='task' AND r.deleted_at IS NULL AND r.task_lifecycle='open'
    AND r.task_revision::text = ${suggestions.suggestion}->>'expectedSourceRevision'))`;

// Eligibility matches both readers. A project member can read the owner's task,
// but cannot move it to a private list or create a card in the owner's queue.
export async function requireOwnedOpenTask(tx: Tx, userId: string, id: string, revision: string) {
  const [row] = await tx
    .select({ id: reminders.id })
    .from(reminders)
    .where(
      and(
        eq(reminders.userId, userId),
        eq(reminders.id, id),
        eq(reminders.kind, "task"),
        eq(reminders.taskLifecycle, "open"),
        isNull(reminders.deletedAt),
        eq(reminders.taskRevision, Number(revision)),
      ),
    );
  if (!row) throw new AppError("conflict", "Only an unchanged task you own can be proposed.");
}

// Serialize admission and Undo across both card types, including the empty-queue case.
export async function lockTaskQueue(tx: Tx, userId: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${"task-suggestions:" + userId},0))`,
  );
}

export async function requireTaskSlot(tx: Tx, userId: string) {
  const [mail] = await tx
    .select({ profile: managedMailProfiles.profile })
    .from(managedMailProfiles)
    .where(eq(managedMailProfiles.userId, userId));
  const limit = taskSuggestionLimit[mail?.profile.interrupt ?? "when_it_cant_wait"];
  const [waiting] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(suggestions)
    .where(
      and(eq(suggestions.userId, userId), eq(suggestions.status, "pending"), currentSuggestion),
    );
  const [scheduled] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(proposals)
    .where(
      and(
        eq(proposals.userId, userId),
        eq(proposals.workspace, "tasks"),
        eq(proposals.status, "pending"),
        currentTaskSchedule,
      ),
    );
  if ((waiting?.count ?? 0) + (scheduled?.count ?? 0) >= limit)
    throw new AppError(
      "conflict",
      "The maximum number of Tasks cards is already waiting. Answer a card first.",
    );
}
