import {
  auditEvents,
  automationHostSchedules,
  calendarEvents,
  type Database,
  mailMessages,
  mailThreads,
  managedMailDecisions,
  reminders,
  tasksAgentItems,
} from "@personal-os/database";
import {
  type AnswerTasksAgentItemInput,
  createTaskInputSchema,
  DECISION_UNDO_WINDOW_MS,
  isTasksHostScopeSet,
  type ParsedAskAboutStaleTask,
  type ParsedCloseOutTask,
  type ParsedPlanWeekTasks,
  type ParsedSuggestTaskFromMail,
  type Task,
  type TasksAgentAnswerResult,
  type TasksAgentEvidence,
  type TasksAgentItem,
  type TasksAgentWriteResult,
  tasksHostScopes,
  type WeekTaskPicks,
} from "@personal-os/domain";
import { and, desc, eq, exists, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  createWorkspaceAgentHostService,
  type WorkspaceAgentHostConfig,
} from "../agents/workspace-agent-host-service.js";
import { answeredByLabel, workspaceChat } from "../agents/workspace-chat.js";
import { sha256Json } from "../digest.js";
import { AppError } from "../errors.js";
import { taskTimezoneForViewer } from "../serialization.js";
import type { Principal } from "../types.js";
import {
  TASKS_AGENT_INSTRUCTION_VERSION,
  tasksAgentBootstrap,
  tasksAgentInstallInstructions,
  tasksAgentWorkflow,
} from "./agent-instructions.js";
import { type DependencySnapshot, evaluateTaskDependencies } from "./dependencies.js";
import { eligibleWeekTasks, type PickPreview, type TaskReadiness } from "./eligibility.js";
import type { createTaskService } from "./service.js";
import { receivesDueAlert } from "./sharing-access.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Row = typeof tasksAgentItems.$inferSelect;
type MutationContext = { principal: Principal; requestId: string };
type Tasks = Pick<
  ReturnType<typeof createTaskService>,
  "cancel" | "complete" | "create" | "get" | "reopen" | "trash" | "update"
>;

/** Tasks' entry on the shared workspace agent host. Tasks owns only these values. */
export const tasksAgentHostConfig: WorkspaceAgentHostConfig = {
  key: "tasks",
  workspace: "tasks",
  scopes: tasksHostScopes,
  // A broader connection may host it too; its instructions keep its writes to Tasks.
  noun: "Tasks",
  label: "Tasks agent",
  accessMessage:
    "Use the original connected agent with Tasks read and write, Mail read, Calendar read and Reminders read.",
  lockPrefix: "tasks-agent",
  audit: { host: "tasks_host", run: "tasks_maintenance_run", prefix: "tasks.host" },
  instructionVersion: TASKS_AGENT_INSTRUCTION_VERSION,
  installInstructions: tasksAgentInstallInstructions,
  bootstrap: tasksAgentBootstrap,
  instructions: (host) =>
    `For this invocation pass host ${JSON.stringify(host)} to suggest_task_from_mail, close_out_task, ask_about_stale_task and plan_week_tasks.\n\n${tasksAgentWorkflow}`,
};

export function createTasksAgentHostService(db: Database, now: () => Date) {
  return createWorkspaceAgentHostService(db, now, tasksAgentHostConfig);
}

/** A stable UUID for a create the person answered, so a retried yes adds one task. */
function answerKey(id: string, revision: number) {
  const hex = sha256Json(["tasks-agent-answer", id, revision]);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function day(value: string | Date, timeZone: string | null) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: timeZone ?? "UTC",
  }).format(new Date(value));
}

type Proposal = {
  action?: "drop" | "reschedule";
  dueAt?: string | null;
  notes?: string | null;
  timezone?: string | null;
  picks?: { taskId: string; reason: string }[];
};

// The first Project deadline cannot inherit a private zone, so a card naming
// that zone's day could promise a different date. Never probe another planner's slot.
function requiresDirectDeadline(
  task: Pick<Task, "assigneeUserId" | "projectId" | "timezone"> & { dueAt: string | Date | null },
  userId: string,
) {
  return (
    !task.dueAt &&
    ((task.assigneeUserId ?? userId) !== userId ||
      (task.projectId !== null && task.timezone !== null))
  );
}

const changed = () => new AppError("conflict", "This changed since you answered.");
const reopenedByPerson = () =>
  new AppError("conflict", "Someone reopened this task. Ask in the Tasks channel instead.");

/**
 * The Tasks agent's own writes: cards for to-dos found in Mail, close-outs on evidence with Undo,
 * stale-task questions and the Sunday picks. Every agent write is bound to its live registration;
 * every task change goes through the Tasks service so revisions and audit stay its own.
 */
export function createTasksAgentService({
  db,
  tasks,
  hosts,
  now,
  readiness,
  lockCompletionDependencies,
}: {
  db: Database;
  tasks: Tasks;
  readiness?: TaskReadiness;
  /** Trusted reader only. Lock the current closure and fetch the independent revision reviewed
   * for this evidence and task revision. Missing review or links cannot authorize completion. */
  lockCompletionDependencies?: (
    tx: Tx,
    scope: {
      userId: string;
      projectId: string;
      taskId: string;
      taskRevision: number;
      evidence: TasksAgentEvidence;
    },
  ) => Promise<{ snapshot: DependencySnapshot; reviewedRevision: number } | null>;
  hosts: ReturnType<typeof createTasksAgentHostService>;
  now: () => Date;
}) {
  async function present(rows: Row[]): Promise<TasksAgentItem[]> {
    const hostIds = [...new Set(rows.flatMap((row) => row.hostScheduleId ?? []))];
    const found = hostIds.length
      ? await db
          .select({ id: automationHostSchedules.id, schedule: automationHostSchedules.schedule })
          .from(automationHostSchedules)
          .where(inArray(automationHostSchedules.id, hostIds))
      : [];
    const labels = new Map(found.map((host) => [host.id, answeredByLabel(host.schedule)]));
    // A stale question applies only while its task is open at the revision it asked about.
    const askedIds = rows.flatMap((row) =>
      row.kind === "stale" && row.status === "pending" && row.taskId ? [row.taskId] : [],
    );
    const current = askedIds.length
      ? await db
          .select({
            id: reminders.id,
            revision: reminders.taskRevision,
            assigneeUserId: reminders.assigneeUserId,
            projectId: reminders.taskProjectId,
            timezone: reminders.timezone,
            dueAt: reminders.dueAt,
          })
          .from(reminders)
          .where(
            and(
              inArray(reminders.id, askedIds),
              eq(reminders.kind, "task"),
              eq(reminders.taskLifecycle, "open"),
              isNull(reminders.deletedAt),
            ),
          )
      : [];
    const openTasks = new Map(current.map((task) => [task.id, task]));
    const at = now().getTime();
    return rows.map((row): TasksAgentItem => {
      const proposal = row.proposal as Proposal;
      const task = row.taskId ? openTasks.get(row.taskId) : undefined;
      const expired =
        row.kind === "stale" &&
        row.status === "pending" &&
        (!task ||
          task.revision !== row.taskRevision ||
          (proposal.action === "reschedule" && requiresDirectDeadline(task, row.userId)));
      // Handled reschedules can predate private reservations. Their stored zone
      // may have belonged to a different planner, even after a later reassignment.
      const hideZone =
        expired ||
        (row.kind === "stale" && proposal.action === "reschedule" && row.status !== "pending");
      const undoUntil =
        (row.status === "accepted" || row.status === "declined") && row.answeredAt
          ? row.answeredAt.getTime() + DECISION_UNDO_WINDOW_MS
          : null;
      return {
        id: row.id,
        kind: row.kind as TasksAgentItem["kind"],
        status: expired ? "expired" : row.status,
        revision: row.revision,
        action:
          row.kind === "suggestion"
            ? "add"
            : row.kind === "close_out"
              ? "complete"
              : (proposal.action ?? "drop"),
        title: row.title,
        taskId: row.taskId,
        dueAt: proposal.dueAt ?? null,
        timezone: hideZone ? null : (proposal.timezone ?? null),
        notes: proposal.notes ?? null,
        reason: row.reason,
        mailMessageId: row.mailMessageId,
        mailThreadId: row.mailThreadId,
        evidence:
          row.evidenceKind && row.evidenceSummary
            ? {
                kind: row.evidenceKind as TasksAgentEvidence["kind"],
                id: row.evidenceId,
                summary: row.evidenceSummary,
              }
            : null,
        addedBy: (row.hostScheduleId && labels.get(row.hostScheduleId)) || null,
        createdAt: row.createdAt.toISOString(),
        answeredAt: row.answeredAt?.toISOString() ?? null,
        undoUntil: undoUntil && undoUntil > at ? new Date(undoUntil).toISOString() : null,
        undoneAt: row.undoneAt?.toISOString() ?? null,
      };
    });
  }

  async function presentOne(row: Row) {
    return (await present([row]))[0] as TasksAgentItem;
  }

  async function find(userId: string, id: string) {
    const [row] = await db
      .select()
      .from(tasksAgentItems)
      .where(
        and(
          eq(tasksAgentItems.userId, userId),
          eq(tasksAgentItems.id, id),
          ne(tasksAgentItems.kind, "week_plan"),
        ),
      );
    if (!row) throw new AppError("not_found", "That Tasks agent item wasn’t found.");
    return row;
  }

  async function byKey(tx: Tx | Database, userId: string, dedupeKey: string) {
    const [row] = await tx
      .select()
      .from(tasksAgentItems)
      .where(and(eq(tasksAgentItems.userId, userId), eq(tasksAgentItems.dedupeKey, dedupeKey)));
    return row;
  }

  /** Insert once per dedupe key; a concurrent insert of the same key is reported as a conflict. */
  async function insertOnce(tx: Tx, values: typeof tasksAgentItems.$inferInsert) {
    const [row] = await tx.insert(tasksAgentItems).values(values).onConflictDoNothing().returning();
    if (!row) throw new AppError("conflict", "This was just recorded. Try again to read it.");
    return row;
  }

  /** The person's own open task, read inside the agent's transaction. */
  async function ownOpenTask(tx: Tx, userId: string, taskId: string, expectedRevision: number) {
    const [task] = await tx
      .select({
        id: reminders.id,
        title: reminders.title,
        revision: reminders.taskRevision,
        lifecycle: reminders.taskLifecycle,
        dueAt: reminders.dueAt,
        userId: reminders.userId,
        assigneeUserId: reminders.assigneeUserId,
        projectId: reminders.taskProjectId,
        timezone: reminders.timezone,
      })
      .from(reminders)
      .where(
        and(
          eq(reminders.id, taskId),
          eq(reminders.userId, userId),
          eq(reminders.kind, "task"),
          isNull(reminders.deletedAt),
        ),
      );
    if (!task) throw new AppError("not_found", "That task wasn’t found.");
    if (task.lifecycle !== "open") throw new AppError("conflict", "That task isn’t open.");
    if (task.revision !== expectedRevision)
      throw new AppError("conflict", "That task changed. Read it again before acting on it.");
    return { ...task, timezone: taskTimezoneForViewer(task, userId) };
  }

  /** Check record ownership, age and completion state. The agent must match the action. */
  async function requireEvidence(
    tx: Tx,
    userId: string,
    evidence: TasksAgentEvidence,
    taskCreatedAt: Date,
  ) {
    const tooOld = () =>
      new AppError(
        "conflict",
        "That evidence is from before the task was added, so it doesn’t show the task done.",
      );
    if (evidence.kind === "mail_message") {
      const [message] = await tx
        .select({ id: mailMessages.id, receivedAt: mailMessages.receivedAt })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
        .where(
          and(
            eq(mailMessages.id, evidence.id),
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
          ),
        )
        // Keep both the message and its live thread stable through the prerequisite
        // review, Task write and receipt. A pending trash must be rechecked first.
        .for("share");
      if (!message) throw new AppError("not_found", "That Mail message wasn’t found.");
      if (message.receivedAt <= taskCreatedAt) throw tooOld();
      return;
    }
    if (evidence.kind === "calendar_event") {
      const [event] = await tx
        .select({ endsAt: calendarEvents.endsAt })
        .from(calendarEvents)
        .where(
          and(
            eq(calendarEvents.id, evidence.id),
            eq(calendarEvents.userId, userId),
            isNull(calendarEvents.deletedAt),
          ),
        );
      if (!event) throw new AppError("not_found", "That Calendar event wasn’t found.");
      if (event.endsAt > now())
        throw new AppError(
          "conflict",
          "That event hasn’t ended, so it doesn’t show the task done.",
        );
      if (event.endsAt <= taskCreatedAt) throw tooOld();
      throw new AppError(
        "conflict",
        "An ended Calendar event doesn’t prove completion. Ask the person if the task is done.",
      );
    }
    const [reminder] = await tx
      .select({ completedAt: reminders.completedAt })
      .from(reminders)
      .where(
        and(
          eq(reminders.id, evidence.id),
          eq(reminders.userId, userId),
          eq(reminders.kind, "reminder"),
          isNull(reminders.deletedAt),
        ),
      )
      .for("share");
    if (!reminder) throw new AppError("not_found", "That reminder wasn’t found.");
    if (!reminder.completedAt)
      throw new AppError(
        "conflict",
        "That reminder isn’t completed, so it doesn’t show the task done.",
      );
    if (reminder.completedAt <= taskCreatedAt) throw tooOld();
  }

  async function postToChannel(
    tx: Tx,
    userId: string,
    post: { text: string; idempotencyKey: string; recordRefs: { kind: string; id: string }[] },
  ) {
    return workspaceChat(tx, userId, "tasks").post(post);
  }

  /** Mark a card answered only if it is still the revision the person saw. */
  function settle(userId: string, row: Row, set: Partial<typeof tasksAgentItems.$inferInsert>) {
    return async (tx: Tx) => {
      const updated = await tx
        .update(tasksAgentItems)
        .set({ ...set, revision: row.revision + 1, updatedAt: now() })
        .where(
          and(
            eq(tasksAgentItems.userId, userId),
            eq(tasksAgentItems.id, row.id),
            eq(tasksAgentItems.status, row.status),
            eq(tasksAgentItems.revision, row.revision),
          ),
        )
        .returning({ id: tasksAgentItems.id });
      if (!updated.length) throw changed();
    };
  }

  /** A task change refused because the task moved on means the card no longer applies. */
  async function orStale<T>(work: () => Promise<T>): Promise<T | "stale"> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof AppError && (error.code === "conflict" || error.code === "not_found"))
        return "stale";
      throw error;
    }
  }

  /** The picks for one week, or the most recent week, with each task as it is now. */
  async function weekPicks(userId: string, weekOf?: string): Promise<WeekTaskPicks | null> {
    const [row] = await db
      .select()
      .from(tasksAgentItems)
      .where(
        and(
          eq(tasksAgentItems.userId, userId),
          eq(tasksAgentItems.kind, "week_plan"),
          eq(tasksAgentItems.status, "accepted"),
          weekOf ? eq(tasksAgentItems.dedupeKey, `week:${weekOf}`) : undefined,
        ),
      )
      .orderBy(desc(tasksAgentItems.dedupeKey))
      .limit(1);
    if (!row) return null;
    const picked = (row.proposal as Proposal).picks ?? [];
    const ids = picked.map((pick) => pick.taskId);
    const week = row.dedupeKey.slice("week:".length);
    const found = await eligibleWeekTasks(db, userId, week, ids, readiness);
    const open = new Map(found.map((task) => [task.id, task]));
    const [label] = row.hostScheduleId
      ? await db
          .select({ schedule: automationHostSchedules.schedule })
          .from(automationHostSchedules)
          .where(eq(automationHostSchedules.id, row.hostScheduleId))
      : [];
    return {
      weekOf: week,
      pickId: row.id,
      pickRevision: row.revision,
      picks: picked.flatMap((pick) => {
        const task = open.get(pick.taskId);
        return task
          ? [
              {
                taskId: task.id,
                title: task.title,
                reason: pick.reason,
                dueAt: task.dueAt?.toISOString() ?? null,
                scheduledAt: null,
                taskRevision: task.taskRevision,
                readinessRevision: task.readinessRevision,
                priority: task.priority,
                estimateMinutes: task.estimateMinutes,
              },
            ]
          : [];
      }),
      pickedAt: row.updatedAt.toISOString(),
      pickedBy: label ? answeredByLabel(label.schedule) : null,
    };
  }

  return {
    /**
     * The 100 most recent cards still waiting, plus the 50 most recent handled items. The app and
     * MCP read the same list, so an agent never sees less than the person. Waiting cards are
     * bounded too: a stale question whose task moved on stays pending in storage (it shows as
     * expired), so an unanswered backlog must not grow the read without limit.
     */
    async list(userId: string): Promise<TasksAgentItem[]> {
      const items = and(eq(tasksAgentItems.userId, userId), ne(tasksAgentItems.kind, "week_plan"));
      const [waiting, handled] = await Promise.all([
        db
          .select()
          .from(tasksAgentItems)
          .where(and(items, eq(tasksAgentItems.status, "pending")))
          .orderBy(desc(tasksAgentItems.createdAt), desc(tasksAgentItems.id))
          .limit(100),
        db
          .select()
          .from(tasksAgentItems)
          .where(and(items, ne(tasksAgentItems.status, "pending")))
          .orderBy(desc(tasksAgentItems.createdAt), desc(tasksAgentItems.id))
          .limit(50),
      ]);
      return present([...waiting, ...handled]);
    },

    /** Offer one to-do found in a Mail message as a yes/no card. Once per message. */
    async suggestFromMail(
      principal: Principal,
      input: ParsedSuggestTaskFromMail,
    ): Promise<TasksAgentWriteResult> {
      const userId = principal.userId;
      const digest = sha256Json({
        mailMessageId: input.mailMessageId,
        task: input.task,
        evidence: input.evidence,
      });
      const result = await hosts.asHost(principal, input.host, async (tx, host) => {
        const dedupeKey = `mail:${input.mailMessageId}`;
        const existing = await byKey(tx, userId, dedupeKey);
        if (existing) {
          if (existing.inputFingerprint !== digest)
            throw new AppError(
              "conflict",
              "A card was already offered from this message. One message gives one card.",
            );
          return { outcome: "replayed" as const, row: existing };
        }
        const [message] = await tx
          .select({ id: mailMessages.id, threadId: mailMessages.threadId })
          .from(mailMessages)
          .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
          .where(
            and(
              eq(mailMessages.id, input.mailMessageId),
              eq(mailThreads.userId, userId),
              isNull(mailThreads.deletedAt),
            ),
          );
        if (!message) throw new AppError("not_found", "That Mail message wasn’t found.");
        const [asked] = await tx
          .select({ card: managedMailDecisions.card })
          .from(managedMailDecisions)
          .where(
            and(
              eq(managedMailDecisions.threadId, message.threadId),
              eq(managedMailDecisions.userId, userId),
            ),
          );
        if (
          asked?.card.sourceMessageId === message.id &&
          (asked.card.offer?.kind === "reminder" || asked.card.offer?.kind === "task")
        )
          throw new AppError(
            "conflict",
            "Mail already offers this from the same message. Leave it to Mail.",
          );
        const row = await insertOnce(tx, {
          userId,
          kind: "suggestion",
          dedupeKey,
          mailMessageId: message.id,
          mailThreadId: message.threadId,
          hostScheduleId: host.id,
          title: input.task.title,
          proposal: {
            notes: input.task.notes,
            dueAt: input.task.dueAt,
            timezone: input.task.timezone,
          },
          evidenceKind: "mail_message",
          evidenceId: message.id,
          evidenceSummary: input.evidence.summary,
          inputFingerprint: digest,
        });
        return { outcome: "created" as const, row };
      });
      return { outcome: result.outcome, item: await presentOne(result.row) };
    },

    /**
     * Complete a task by itself because evidence shows it is done (decided December 8), record
     * the evidence, post it in the Tasks channel and keep Undo. The same task and evidence is
     * recorded once. A prior close-out or a recorded manual reopen keeps the task open.
     */
    async closeOut(
      context: MutationContext,
      input: ParsedCloseOutTask,
    ): Promise<TasksAgentWriteResult> {
      const { principal } = context;
      const userId = principal.userId;
      const dedupeKey = `close:${input.taskId}:${input.evidence.kind}:${input.evidence.id}`;
      // Read a receipt and its current task together under the live registration. Never
      // lock a task here: new writes take hierarchy locks first, then bind the host again.
      const earlier = await hosts.asHost(principal, input.host, async (tx, host) => {
        const [prior] = await tx
          .select({
            item: tasksAgentItems,
            lifecycle: reminders.taskLifecycle,
            revision: reminders.taskRevision,
          })
          .from(tasksAgentItems)
          .innerJoin(reminders, eq(reminders.id, tasksAgentItems.taskId))
          .where(
            and(
              eq(tasksAgentItems.userId, userId),
              eq(tasksAgentItems.kind, "close_out"),
              eq(tasksAgentItems.dedupeKey, dedupeKey),
              eq(reminders.id, input.taskId),
              eq(reminders.userId, userId),
              receivesDueAlert(userId),
              isNull(reminders.deletedAt),
            ),
          );
        if (!prior) return null;
        if (prior.item.hostScheduleId !== host.id)
          throw new AppError("forbidden", "Use the original Tasks agent for this close-out.");
        if (
          prior.lifecycle === "completed" &&
          prior.item.status === "closed" &&
          prior.revision === prior.item.resultRevision
        )
          return prior.item;
        if (prior.lifecycle === "open") throw reopenedByPerson();
        throw new AppError("conflict", "That task isn’t open.");
      });
      if (earlier) return { outcome: "replayed", item: await presentOne(earlier) };
      let authorized: { tx: Tx; hostId: string } | undefined;
      let saved: Row | undefined;
      await tasks.complete(
        input.taskId,
        { expectedRevision: input.expectedRevision },
        context,
        async (tx, after) => {
          if (authorized?.tx !== tx)
            throw new AppError(
              "conflict",
              "Task completion was not authorized in this transaction.",
            );
          saved = await insertOnce(tx, {
            userId,
            kind: "close_out",
            status: "closed",
            dedupeKey,
            taskId: input.taskId,
            taskRevision: input.expectedRevision,
            resultRevision: after.revision,
            hostScheduleId: authorized.hostId,
            title: after.title,
            evidenceKind: input.evidence.kind,
            evidenceId: input.evidence.id,
            evidenceSummary: input.evidence.summary,
            ...(input.evidence.kind === "mail_message" ? { mailMessageId: input.evidence.id } : {}),
            inputFingerprint: sha256Json({ taskId: input.taskId, evidence: input.evidence }),
          });
          await postToChannel(tx, userId, {
            text: `Marked “${after.title}” done. ${input.evidence.summary} You can undo this.`,
            idempotencyKey: `tasks-agent-close:${saved.id}`,
            recordRefs: [
              { kind: "tasks_agent_item", id: saved.id },
              { kind: "task", id: input.taskId },
              { kind: input.evidence.kind, id: input.evidence.id },
            ],
          });
        },
        async (tx) => {
          const host = await hosts.bind(tx, principal, input.host);
          // The Project and task are locked by complete. Keep the owner-only grant and
          // apply the same assignment rule as due alerts before committing the transition.
          // Shared reopens are audited under the acting member. Check only the existence
          // of a manual reopen for this exact owner-authorized task, never audit payloads.
          const [own] = await tx
            .select({
              createdAt: reminders.createdAt,
              projectId: reminders.taskProjectId,
              manuallyReopened: exists(
                tx
                  .select({ one: sql`1` })
                  .from(auditEvents)
                  .where(
                    and(
                      eq(auditEvents.entityType, "task"),
                      eq(auditEvents.entityId, reminders.id),
                      eq(auditEvents.action, "task.reopened"),
                      eq(auditEvents.actorType, "user"),
                    ),
                  ),
              ),
            })
            .from(reminders)
            .where(
              and(
                eq(reminders.id, input.taskId),
                eq(reminders.userId, userId),
                receivesDueAlert(userId),
              ),
            );
          if (!own)
            throw new AppError(
              "forbidden",
              "The Tasks agent can only close tasks you own. Shared tasks must also be assigned to you.",
            );
          if (own.manuallyReopened) throw reopenedByPerson();
          // The task was open until this change, so any earlier close-out of it was reversed:
          // by Undo, or by the person reopening it in Tasks. Either way it stays theirs.
          const [closedBefore] = await tx
            .select({ id: tasksAgentItems.id })
            .from(tasksAgentItems)
            .where(
              and(
                eq(tasksAgentItems.userId, userId),
                eq(tasksAgentItems.kind, "close_out"),
                eq(tasksAgentItems.taskId, input.taskId),
              ),
            )
            .limit(1);
          if (closedBefore) throw reopenedByPerson();
          await requireEvidence(tx, userId, input.evidence, own.createdAt);
          // Only Project tasks can have C8 links. No reader is installed in the app yet.
          if (own.projectId && lockCompletionDependencies) {
            const review = await lockCompletionDependencies(tx, {
              userId,
              projectId: own.projectId,
              taskId: input.taskId,
              taskRevision: input.expectedRevision,
              evidence: input.evidence,
            });
            const snapshot = review?.snapshot;
            const check =
              snapshot &&
              snapshot.viewerId === userId &&
              snapshot.ownerId === userId &&
              snapshot.projectId === own.projectId &&
              snapshot.tasks.get(input.taskId)?.access === "edit" &&
              evaluateTaskDependencies(snapshot, input.taskId);
            if (!check || check.state !== "ready" || check.revision !== review?.reviewedRevision)
              throw new AppError(
                "conflict",
                "Confirm the task’s remaining steps before closing it.",
              );
          }
          authorized = { tx, hostId: host.id };
        },
      );
      if (!saved) throw new AppError("internal_error", "Task completion was not recorded.");
      return { outcome: "created", item: await presentOne(saved) };
    },

    /** Ask once per task revision whether to drop a stale task or move its due date. */
    async askAboutStale(
      principal: Principal,
      input: ParsedAskAboutStaleTask,
    ): Promise<TasksAgentWriteResult> {
      const userId = principal.userId;
      const digest = sha256Json({
        taskId: input.taskId,
        expectedRevision: input.expectedRevision,
        reason: input.reason,
        proposal: input.proposal,
      });
      if (
        input.proposal.action === "reschedule" &&
        new Date(input.proposal.dueAt).getTime() <= now().getTime()
      )
        throw new AppError("invalid_request", "Propose a due date in the future.");
      const result = await hosts.asHost(principal, input.host, async (tx, host) => {
        const dedupeKey = `stale:${input.taskId}:${input.expectedRevision}`;
        const existing = await byKey(tx, userId, dedupeKey);
        if (existing) {
          if (existing.inputFingerprint !== digest)
            throw new AppError("conflict", "You already asked about this task.");
          return { outcome: "replayed" as const, row: existing };
        }
        const task = await ownOpenTask(tx, userId, input.taskId, input.expectedRevision);
        if (input.proposal.action === "reschedule" && requiresDirectDeadline(task, userId)) {
          throw new AppError("conflict", "Set the first deadline for this task in Tasks.");
        }
        const proposal =
          input.proposal.action === "reschedule"
            ? { action: "reschedule", dueAt: input.proposal.dueAt, timezone: task.timezone }
            : { action: "drop" };
        const row = await insertOnce(tx, {
          userId,
          kind: "stale",
          dedupeKey,
          taskId: task.id,
          taskRevision: input.expectedRevision,
          hostScheduleId: host.id,
          title: task.title,
          proposal,
          reason: input.reason,
          inputFingerprint: digest,
        });
        const question =
          input.proposal.action === "reschedule"
            ? `Move “${task.title}” to ${day(input.proposal.dueAt, task.timezone)}?`
            : `Remove “${task.title}” from your tasks?`;
        await postToChannel(tx, userId, {
          text: `${input.reason} ${question} It’s in your decisions, and nothing changes until you answer.`,
          idempotencyKey: `tasks-agent-stale:${row.id}`,
          recordRefs: [
            { kind: "tasks_agent_item", id: row.id },
            { kind: "task", id: task.id },
          ],
        });
        return { outcome: "created" as const, row };
      });
      return { outcome: result.outcome, item: await presentOne(result.row) };
    },

    /**
     * The Sunday plan: Tasks picks which open tasks get time this week; Calendar reads the picks
     * and picks when. Picking again for the same week replaces the picks.
     */
    async planWeek(principal: Principal, input: ParsedPlanWeekTasks): Promise<WeekTaskPicks> {
      const userId = principal.userId;
      const digest = sha256Json({ weekOf: input.weekOf, picks: input.picks });
      const ids = input.picks.map((pick) => pick.taskId);
      await hosts.asHost(principal, input.host, async (tx, host) => {
        const open = await eligibleWeekTasks(tx, userId, input.weekOf, ids, readiness);
        if (open.length !== ids.length)
          throw new AppError("not_found", "One of the picked tasks is unavailable for planning.");
        const dedupeKey = `week:${input.weekOf}`;
        const [existing] = await tx
          .select()
          .from(tasksAgentItems)
          .where(and(eq(tasksAgentItems.userId, userId), eq(tasksAgentItems.dedupeKey, dedupeKey)))
          .for("update");
        if (existing?.inputFingerprint === digest) return;
        const values = {
          proposal: { picks: input.picks },
          hostScheduleId: host.id,
          inputFingerprint: digest,
        };
        if (existing)
          await tx
            .update(tasksAgentItems)
            .set({ ...values, revision: existing.revision + 1, updatedAt: now() })
            .where(eq(tasksAgentItems.id, existing.id));
        else
          await insertOnce(tx, {
            ...values,
            userId,
            kind: "week_plan",
            status: "accepted",
            dedupeKey,
            title: `Week of ${input.weekOf}`,
          });
        if (!open.length) return;
        // The channel outlives Project access. Resolve shared titles only on a fresh week read.
        const titles = new Map(
          open.filter((task) => !task.assigneeUserId).map((task) => [task.id, task.title]),
        );
        await postToChannel(tx, userId, {
          text: `For the week of ${day(`${input.weekOf}T12:00:00Z`, null)}: ${ids
            .map((id) => (titles.has(id) ? `“${titles.get(id)}”` : "a shared task"))
            .join(", ")}. Calendar will suggest when.`,
          idempotencyKey: `tasks-agent-week:${input.weekOf}:${digest}`,
          recordRefs: ids.filter((id) => titles.has(id)).map((id) => ({ kind: "task", id })),
        });
      });
      return (await weekPicks(userId, input.weekOf)) as WeekTaskPicks;
    },

    weekPicks,

    /** Recheck the selected pick inside Calendar's hold transaction, never against the latest week. */
    async checkWeekPick(tx: Tx, userId: string, weekOf: string, preview: PickPreview) {
      // Interpret the requested local date as a weekday without the server's timezone.
      if (
        !readiness ||
        preview.readinessRevision === null ||
        weekOf !== preview.weekOf ||
        new Date(`${weekOf}T00:00:00Z`).getUTCDay() !== 1
      )
        return false;
      const [row] = await tx
        .select({ proposal: tasksAgentItems.proposal })
        .from(tasksAgentItems)
        .where(
          and(
            eq(tasksAgentItems.userId, userId),
            eq(tasksAgentItems.id, preview.pickId),
            eq(tasksAgentItems.kind, "week_plan"),
            eq(tasksAgentItems.status, "accepted"),
            eq(tasksAgentItems.dedupeKey, `week:${weekOf}`),
            eq(tasksAgentItems.revision, preview.pickRevision),
          ),
        )
        .for("update");
      if (!row || !(row.proposal as Proposal).picks?.some((pick) => pick.taskId === preview.taskId))
        return false;
      const [task] = await eligibleWeekTasks(
        tx,
        userId,
        weekOf,
        [preview.taskId],
        readiness,
        "reserve",
      );
      return (
        task !== undefined &&
        task.taskRevision === preview.taskRevision &&
        task.readinessRevision === preview.readinessRevision
      );
    },

    /**
     * The person's yes or no on a card. Yes adds the task from Mail, drops (cancels) a stale task
     * or moves its due date; no changes nothing. The Tasks agent never answers its own cards.
     */
    async answer(
      context: MutationContext,
      id: string,
      input: AnswerTasksAgentItemInput,
    ): Promise<TasksAgentAnswerResult> {
      const { principal } = context;
      const userId = principal.userId;
      if (principal.actorType === "agent" && isTasksHostScopeSet([...principal.scopes]))
        throw new AppError("forbidden", "The Tasks agent never answers its own cards.");
      const row = await find(userId, id);
      if (row.kind === "close_out")
        throw new AppError("invalid_request", "A close-out has nothing to answer; use Undo.");
      const stale = async () => ({
        outcome: "stale" as const,
        item: await presentOne(await find(userId, id)),
      });
      if (row.status !== "pending" || row.revision !== input.expectedRevision) return stale();
      const answered = { answeredAt: now(), answeredBy: principal.actorId };
      const proposal = row.proposal as Proposal;
      if (input.answer === "no") {
        if (row.kind === "stale" && proposal.action === "reschedule") {
          const item = await presentOne(row);
          if (item.status === "expired") return { outcome: "stale", item };
        }
        const done = await orStale(() =>
          db.transaction(settle(userId, row, { ...answered, status: "declined" })),
        );
        return done === "stale"
          ? stale()
          : { outcome: "applied", item: await presentOne(await find(userId, id)) };
      }
      let done: unknown;
      if (row.kind === "suggestion") {
        const notes = [proposal.notes, `From Mail: ${row.evidenceSummary}`]
          .filter(Boolean)
          .join("\n\n");
        done = await orStale(() =>
          tasks.create(
            createTaskInputSchema.parse({
              title: row.title,
              notes: notes.slice(0, 10_000),
              dueAt: proposal.dueAt ?? null,
              timezone: proposal.timezone ?? null,
              idempotencyKey: answerKey(row.id, row.revision),
            }),
            context,
            (tx, task) =>
              settle(userId, row, {
                ...answered,
                status: "accepted",
                taskId: task.id,
                resultRevision: task.revision,
              })(tx),
          ),
        );
      } else if (!row.taskId || row.taskRevision === null) {
        done = "stale";
      } else if (proposal.action === "reschedule" && proposal.dueAt) {
        const taskId = row.taskId,
          taskRevision = row.taskRevision,
          dueAt = proposal.dueAt;
        done = await orStale(async () => {
          const before = await tasks.get(taskId, userId);
          if (requiresDirectDeadline(before, userId)) return "stale";
          return tasks.update(
            taskId,
            { dueAt, expectedRevision: taskRevision },
            context,
            settle(userId, row, {
              ...answered,
              status: "accepted",
              resultRevision: taskRevision + 1,
              previous: { dueAt: before.dueAt, timezone: before.timezone },
            }),
          );
        });
      } else {
        done = await orStale(() =>
          tasks.cancel(
            row.taskId as string,
            { expectedRevision: row.taskRevision as number },
            context,
            (tx, after) =>
              settle(userId, row, {
                ...answered,
                status: "accepted",
                resultRevision: after.revision,
              })(tx),
          ),
        );
      }
      if (done === "stale") return stale();
      return { outcome: "applied", item: await presentOne(await find(userId, id)) };
    },

    /**
     * Undo. A close-out reopens the task (the agent may undo when the person says it isn't done).
     * An answer is undone only by whoever gave it, within the decision Undo window, and only while
     * the task is as the answer left it. Repeating an Undo that already happened is safe.
     */
    async undo(context: MutationContext, id: string): Promise<TasksAgentItem> {
      const { principal } = context;
      const userId = principal.userId;
      const row = await find(userId, id);
      if (row.status === "undone" || (row.kind !== "close_out" && row.status === "pending"))
        return presentOne(row);
      if (row.kind === "close_out") {
        if (!row.taskId)
          throw new AppError("conflict", "This task was removed. Restore it from Trash first.");
        const markUndone = async (tx: Tx | Database) => {
          await tx
            .update(tasksAgentItems)
            .set({
              status: "undone",
              undoneAt: now(),
              revision: sql`${tasksAgentItems.revision} + 1`,
              updatedAt: now(),
            })
            .where(and(eq(tasksAgentItems.id, row.id), eq(tasksAgentItems.status, "closed")));
        };
        let task: Task;
        try {
          task = await tasks.get(row.taskId, userId);
        } catch {
          throw new AppError("conflict", "This task was removed. Restore it from Trash first.");
        }
        if (task.lifecycle === "cancelled")
          throw new AppError("conflict", "This task was cancelled since. Reopen it in Tasks.");
        // Already open: the person reopened it in Tasks, so Undo only records that.
        if (task.lifecycle === "open") await db.transaction(markUndone);
        // Undo reverses only this close-out; a task changed since is the person's to reopen.
        else if (task.revision !== row.resultRevision) throw changed();
        else
          try {
            await tasks.reopen(row.taskId, { expectedRevision: task.revision }, context, (tx) =>
              markUndone(tx),
            );
          } catch (error) {
            if (error instanceof AppError && error.code === "conflict") throw changed();
            throw error;
          }
        return presentOne(await find(userId, id));
      }
      if (row.answeredBy !== principal.actorId)
        throw new AppError("forbidden", "Only whoever answered can undo the answer.");
      if (!row.answeredAt || now().getTime() - row.answeredAt.getTime() > DECISION_UNDO_WINDOW_MS)
        throw new AppError("conflict", "The time to undo this decision has passed.");
      const reopen = (set: Partial<typeof tasksAgentItems.$inferInsert> = {}) =>
        settle(userId, row, {
          status: "pending",
          answeredAt: null,
          answeredBy: null,
          ...set,
        });
      const proposal = row.proposal as Proposal;
      const taskId = row.taskId;
      const resultRevision = row.resultRevision;
      try {
        if (row.status === "declined" || !taskId || resultRevision === null)
          await db.transaction(reopen());
        else if (row.kind === "suggestion")
          // Undo of "yes, add it" puts the new task in Trash, where it can still be restored.
          await tasks.trash(taskId, { expectedRevision: resultRevision }, context, (tx) =>
            reopen({ taskId: null, resultRevision: null })(tx),
          );
        else if (proposal.action === "reschedule") {
          // Older answers captured only dueAt. Leave their zone untouched, while
          // restoring explicit null for a newer answer made without a zone.
          const timezone = row.previous?.timezone;
          await tasks.update(
            taskId,
            {
              dueAt: ((row.previous ?? {}) as { dueAt?: string | null }).dueAt ?? null,
              ...(timezone === null || typeof timezone === "string" ? { timezone } : {}),
              expectedRevision: resultRevision,
            },
            context,
            reopen({ taskRevision: resultRevision + 1, resultRevision: null, previous: null }),
          );
        } else
          await tasks.reopen(taskId, { expectedRevision: resultRevision }, context, (tx, after) =>
            reopen({ taskRevision: after.revision, resultRevision: null })(tx),
          );
      } catch (error) {
        if (error instanceof AppError && error.code === "conflict") throw changed();
        throw error;
      }
      return presentOne(await find(userId, id));
    },
  };
}
