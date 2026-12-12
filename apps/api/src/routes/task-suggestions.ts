import {
  type Database,
  mailMessages,
  mailThreads,
  taskSuggestions as suggestions,
  taskLists,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  createTaskInputSchema,
  createTaskListInputSchema,
  idSchema,
  normalizeTaskContainerName,
  SOMEDAY_LIST_NAME,
  STALE_TASK_QUIET_DAYS,
  type TaskSuggestion,
  taskSuggestionInputSchema,
} from "@personal-os/domain";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { createTaskListService } from "../task-list-service.js";
import type { createTaskService } from "../task-service.js";
import { projectIsShared } from "../task-sharing-access.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";
import {
  currentSuggestion as current,
  lockTaskQueue,
  requireOwnedOpenTask,
  requireTaskSlot,
} from "./task-queue.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Dependencies = {
  db: Database;
  tasks: Pick<
    ReturnType<typeof createTaskService>,
    "create" | "get" | "move" | "previewMove" | "trash"
  >;
  lists: Pick<ReturnType<typeof createTaskListService>, "create">;
  now: () => Date;
};
const choices = z.object({ choice: z.enum(["accept", "decline"]) });
const root = "/v1/decisions/task-suggestions";

/**
 * Yes/no Tasks cards an agent proposes: a task found in Mail, or a stale task. A yes to a Mail
 * card creates the task; a no to a stale card moves it to Someday, never to Trash. How many
 * cards may wait at once follows Mail's single interrupt setting.
 */
export function registerTaskSuggestions(
  app: Hono<AppEnv>,
  { db, tasks, lists, now }: Dependencies,
) {
  const scope = (userId: string, id: string) =>
    and(eq(suggestions.userId, userId), eq(suggestions.id, id));
  const presented = (row: typeof suggestions.$inferSelect, fresh = true): TaskSuggestion => ({
    ...row.suggestion,
    status: row.status === "pending" && !fresh ? "stale" : row.status,
  });
  async function latest(userId: string, id: string) {
    const [record] = await db
      .select({ row: suggestions, current })
      .from(suggestions)
      .where(scope(userId, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    return presented(record.row, record.current);
  }
  async function prepare(p: Principal, input: z.infer<typeof taskSuggestionInputSchema>) {
    if (input.kind === "create") {
      const [message] = await db
        .select({
          threadId: mailMessages.threadId,
          from: mailMessages.from,
          subject: mailThreads.subject,
        })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
        .where(
          and(
            eq(mailMessages.id, input.sourceMessageId),
            eq(mailThreads.userId, p.userId),
            isNull(mailThreads.deletedAt),
          ),
        );
      if (!message) throw new AppError("not_found", "That Mail message was not found.");
      const suggestion: TaskSuggestion = {
        kind: "create",
        id: input.id,
        title: input.title,
        notes: input.notes ?? null,
        dueAt: input.dueAt ?? null,
        reason: input.reason,
        source: {
          messageId: input.sourceMessageId,
          threadId: message.threadId,
          subject: message.subject,
          sender: message.from.name || message.from.address,
        },
        createdTaskId: null,
        status: "pending",
      };
      return { suggestion, taskId: null, sourceMessageId: input.sourceMessageId };
    }
    const task = await tasks.get(input.taskId, p.userId);
    if (
      String(task.revision) !== input.expectedSourceRevision ||
      task.lifecycle !== "open" ||
      task.deletedAt
    )
      throw new AppError("conflict", "This task changed.");
    if (
      task.projectId &&
      task.createdByUserId &&
      task.createdByUserId !== p.userId &&
      (await projectIsShared(db, task.projectId))
    )
      throw new AppError("conflict", "This shared task cannot move to Someday.");
    const suggestion: TaskSuggestion = {
      kind: "stale",
      id: input.id,
      taskId: input.taskId,
      title: task.title,
      expectedSourceRevision: input.expectedSourceRevision,
      reason: input.reason,
      previousListId: null,
      previousProjectId: null,
      status: "pending",
    };
    return { suggestion, taskId: input.taskId, sourceMessageId: null };
  }
  async function someday(p: Principal, requestId: string) {
    const normalized = normalizeTaskContainerName(SOMEDAY_LIST_NAME);
    const [found] = await db
      .select({ id: taskLists.id, availability: taskLists.availability })
      .from(taskLists)
      .where(
        and(
          eq(taskLists.userId, p.userId),
          eq(taskLists.normalizedName, normalized),
          isNull(taskLists.deletedAt),
        ),
      );
    if (found?.availability === "active") return found.id;
    if (found) throw new AppError("conflict", "Your Someday list is archived.");
    const input = createTaskListInputSchema.parse({ name: SOMEDAY_LIST_NAME, icon: "star" });
    return (await lists.create(input, { principal: p, requestId })).id;
  }

  app.get(root, requireHuman, requireScope("tasks:read"), async (c) => {
    const rows = await db
      .select()
      .from(suggestions)
      .where(
        and(
          eq(suggestions.userId, c.get("principal").userId),
          eq(suggestions.status, "pending"),
          current,
        ),
      )
      .orderBy(desc(suggestions.createdAt));
    return c.json(rows.map((row) => presented(row)));
  });

  app.post(root, requireScope("today:publish"), requireScope("tasks:read"), async (c) => {
    const p = c.get("principal");
    const input = await parseBody(c, taskSuggestionInputSchema);
    // A Mail card echoes the message's sender and subject, so it needs Mail read access too.
    if (input.kind === "create" && !p.scopes.has("mail:read"))
      throw new AppError("forbidden", "Proposing a task from Mail requires Mail read access.");
    const sameRequest = (record: typeof suggestions.$inferSelect) => {
      const saved = presented(record);
      if (
        !Object.entries(input).every(([key, value]) =>
          key === "sourceMessageId"
            ? saved.kind === "create" && saved.source.messageId === value
            : saved[key as keyof TaskSuggestion] === value,
        )
      )
        throw new AppError("conflict", "That suggestion ID was already used.");
    };
    const existing = await db.query.taskSuggestions.findFirst({ where: scope(p.userId, input.id) });
    if (existing) {
      sameRequest(existing);
      return c.json(await latest(p.userId, input.id));
    }
    const prepared = await prepare(p, input);
    await db.transaction(async (tx) => {
      await lockTaskQueue(tx, p.userId);
      const retry = await tx.query.taskSuggestions.findFirst({ where: scope(p.userId, input.id) });
      if (retry) {
        sameRequest(retry);
        return;
      }
      if (
        await tx.query.workspaceScheduleProposals.findFirst({
          where: and(
            eq(workspaceScheduleProposals.userId, p.userId),
            eq(workspaceScheduleProposals.workspace, "tasks"),
            eq(workspaceScheduleProposals.id, input.id),
          ),
        })
      )
        throw new AppError("conflict", "That decision ID was already used.");
      if (input.kind === "stale") {
        await requireOwnedOpenTask(tx, p.userId, input.taskId, input.expectedSourceRevision);
        const since = new Date(now().getTime() - STALE_TASK_QUIET_DAYS * 86_400_000);
        const [asked] = await tx
          .select({ id: suggestions.id })
          .from(suggestions)
          .where(
            and(
              eq(suggestions.userId, p.userId),
              eq(suggestions.taskId, input.taskId),
              eq(suggestions.kind, "stale"),
              sql`((${suggestions.status} = 'pending' AND ${current}) OR ${suggestions.answeredAt} > ${since.toISOString()}::timestamptz)`,
            ),
          )
          .limit(1);
        if (asked) throw new AppError("conflict", "This task was asked about recently.");
      }
      await requireTaskSlot(tx, p.userId, now());
      const inserted = await tx
        .insert(suggestions)
        .values({
          userId: p.userId,
          id: input.id,
          kind: input.kind,
          taskId: prepared.taskId,
          sourceMessageId: prepared.sourceMessageId,
          suggestion: prepared.suggestion,
        })
        .onConflictDoNothing()
        .returning({ id: suggestions.id });
      if (!inserted.length)
        throw new AppError("conflict", "That Mail message was already proposed as a task.");
    });
    return c.json(await latest(p.userId, input.id));
  });

  app.get(`${root}/:id`, requireHuman, requireScope("tasks:read"), async (c) =>
    c.json(await latest(c.get("principal").userId, idSchema.parse(c.req.param("id")))),
  );

  app.post(`${root}/:id/answer`, requireHuman, requireScope("tasks:write"), async (c) => {
    const principal = c.get("principal"),
      id = idSchema.parse(c.req.param("id")),
      requestId = c.get("requestId");
    const { choice } = await parseBody(c, choices);
    const row = await latest(principal.userId, id);
    const status = choice === "accept" ? "accepted" : "declined";
    if (row.status === status) return c.json(row);
    if (row.status !== "pending")
      throw new AppError("conflict", "This decision was already handled.");
    const settle = async (tx: Tx, patch: Partial<TaskSuggestion> = {}, taskId?: string) => {
      const result = await tx
        .update(suggestions)
        .set({
          status,
          answeredAt: now(),
          ...(taskId ? { taskId } : {}),
          suggestion: sql`${suggestions.suggestion} || ${JSON.stringify(patch)}::jsonb`,
        })
        .where(and(scope(principal.userId, id), eq(suggestions.status, "pending")))
        .returning({ id: suggestions.id });
      if (!result.length) throw new AppError("conflict", "This decision was already handled.");
    };
    const context = { principal, requestId };
    try {
      if (row.kind === "create" && choice === "accept")
        await tasks.create(
          // No idempotency key: a lost response is read back from the settled card, and a card
          // reopened by Undo must be able to create a fresh task.
          createTaskInputSchema.parse({ title: row.title, notes: row.notes, dueAt: row.dueAt }),
          context,
          (tx, task) => settle(tx, { createdTaskId: task.id }, task.id),
        );
      else if (row.kind === "stale" && choice === "decline") {
        // No means "not now": the task moves to Someday, where it stays findable.
        const task = await tasks.get(row.taskId, principal.userId);
        if (String(task.revision) !== row.expectedSourceRevision || task.lifecycle !== "open")
          throw new AppError("conflict", "This task changed.");
        const destinationListId = await someday(principal, requestId);
        if (task.listId === destinationListId) await db.transaction((tx) => settle(tx));
        else {
          const preview = await tasks.previewMove(
            row.taskId,
            { destinationListId, destinationProjectId: null, expectedRevision: task.revision },
            context,
          );
          await tasks.move(
            row.taskId,
            {
              destinationListId,
              destinationProjectId: null,
              expectedRevision: task.revision,
              previewToken: preview.previewToken,
            },
            context,
            (tx) => settle(tx, { previousListId: task.listId, previousProjectId: task.projectId }),
          );
        }
      } else await db.transaction((tx) => settle(tx));
    } catch (error) {
      if (error instanceof AppError && ["conflict", "not_found"].includes(error.code))
        await db
          .update(suggestions)
          .set({ status: "stale", answeredAt: now() })
          .where(and(scope(principal.userId, id), eq(suggestions.status, "pending")));
      throw error;
    }
    return c.json(await latest(principal.userId, id));
  });

  /**
   * The ten-second Undo. A Mail card a yes created goes back to the queue and its untouched task
   * to Trash; a stale task a no moved goes back to its list. Anything changed since is a conflict.
   */
  app.post(`${root}/:id/undo`, requireHuman, requireScope("tasks:write"), async (c) => {
    const principal = c.get("principal"),
      id = idSchema.parse(c.req.param("id")),
      context = { principal, requestId: c.get("requestId") };
    const [record] = await db.select().from(suggestions).where(scope(principal.userId, id));
    if (!record) throw new AppError("not_found", "Decision unavailable.");
    const row = presented(record);
    if (row.status === "pending") return c.json(row);
    if (row.status === "stale") throw new AppError("conflict", "This decision changed.");
    const reopen = async (tx: Tx, patch: Record<string, unknown> = {}, revision?: number) => {
      await lockTaskQueue(tx, principal.userId);
      await requireTaskSlot(tx, principal.userId, now());
      const result = await tx
        .update(suggestions)
        .set({
          status: "pending",
          answeredAt: null,
          ...(row.kind === "create" ? { taskId: null } : {}),
          suggestion: sql`${suggestions.suggestion} || ${JSON.stringify({
            ...patch,
            ...(revision ? { expectedSourceRevision: String(revision) } : {}),
          })}::jsonb`,
        })
        .where(and(scope(principal.userId, id), eq(suggestions.status, record.status)))
        .returning({ id: suggestions.id });
      if (!result.length) throw new AppError("conflict", "This decision changed.");
    };
    if (row.kind === "create" && row.status === "accepted") {
      const created = row.createdTaskId
        ? await tasks.get(row.createdTaskId, principal.userId)
        : null;
      if (created?.revision !== 1 || created.lifecycle !== "open")
        throw new AppError("conflict", "The task changed.");
      await tasks.trash(created.id, { expectedRevision: 1 }, context, (tx) =>
        reopen(tx, { createdTaskId: null }),
      );
    } else if (row.kind === "stale" && row.status === "declined" && row.previousListId) {
      const task = await tasks.get(row.taskId, principal.userId);
      if (task.revision !== Number(row.expectedSourceRevision) + 1 || task.lifecycle !== "open")
        throw new AppError("conflict", "The task changed.");
      const preview = await tasks.previewMove(
        row.taskId,
        {
          destinationListId: row.previousListId,
          destinationProjectId: row.previousProjectId,
          expectedRevision: task.revision,
        },
        context,
      );
      await tasks.move(
        row.taskId,
        {
          destinationListId: row.previousListId,
          destinationProjectId: row.previousProjectId,
          expectedRevision: task.revision,
          previewToken: preview.previewToken,
        },
        context,
        (tx) => reopen(tx, { previousListId: null, previousProjectId: null }, task.revision + 1),
      );
    } else {
      if (row.kind === "stale") {
        const [fresh] = await db
          .select({ current })
          .from(suggestions)
          .where(scope(principal.userId, id));
        if (!fresh?.current) throw new AppError("conflict", "The task changed.");
      }
      await db.transaction((tx) => reopen(tx));
    }
    return c.json(await latest(principal.userId, id));
  });
}
