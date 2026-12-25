import {
  auditEvents,
  type Database,
  reminders,
  taskLists,
  taskProjects,
  taskTemplateCopies,
  taskTemplates,
  users,
} from "@personal-os/database";
import {
  type CopyTaskTemplateInput,
  localDateAt,
  localDateToIso,
  normalizeTaskContainerName,
  type SaveTaskTemplateInput,
  TASK_TEMPLATE_LIMIT,
  type TaskTemplate,
  type TaskTemplateCopy,
  type TaskTemplateItem,
  type TaskTemplateUndo,
  templateTaskDue,
  type UpdateTaskTemplateInput,
} from "@personal-os/domain";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { requireDatabaseRecord } from "./database.js";
import { AppError, isUniqueViolation } from "./errors.js";
import type { Principal } from "./types.js";

type MutationContext = { principal: Principal; requestId: string };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type TemplateRow = typeof taskTemplates.$inferSelect;
type CopyRow = typeof taskTemplateCopies.$inferSelect;

const dayMs = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / dayMs);

function serialize(row: TemplateRow): TaskTemplate {
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    why: row.why,
    anchor: row.anchor,
    tasks: row.tasks,
    revision: row.revision,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
const serializeCopy = (row: CopyRow): TaskTemplateCopy => ({
  id: row.id,
  templateId: row.templateId,
  projectId: row.projectId,
  listId: row.listId,
  name: row.name,
  taskCount: row.taskIds.length,
});

function localMinute(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value ?? 0);
  return part("hour") * 60 + part("minute");
}

export function createTaskTemplateService({ db, now }: { db: Database; now: () => Date }) {
  async function find(tx: Database | Transaction, userId: string, id: string, lock = false) {
    const query = tx
      .select()
      .from(taskTemplates)
      .where(and(eq(taskTemplates.userId, userId), eq(taskTemplates.id, id)));
    const [row] = await (lock ? query.for("update") : query);
    if (!row) throw new AppError("not_found", "The template was not found.");
    return row;
  }
  async function planningZone(tx: Transaction, userId: string) {
    const [user] = await tx
      .select({ timeZone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    return requireDatabaseRecord(user, "The account was not found.").timeZone;
  }
  const audit = (
    tx: Transaction,
    context: MutationContext,
    event: Pick<
      Parameters<typeof auditValues>[0],
      "action" | "after" | "before" | "entityId" | "entityType"
    >,
  ) => tx.insert(auditEvents).values(auditValues({ ...event, ...context }));
  // Titles and notes stay out of the audit log; the count and name say enough.
  const auditState = (row: TemplateRow) => ({
    name: row.name,
    revision: row.revision,
    taskCount: row.tasks.length,
    deletedAt: row.deletedAt?.toISOString() ?? null,
  });

  return {
    async list(userId: string): Promise<TaskTemplate[]> {
      const rows = await db
        .select()
        .from(taskTemplates)
        .where(and(eq(taskTemplates.userId, userId), isNull(taskTemplates.deletedAt)))
        .orderBy(asc(taskTemplates.name), asc(taskTemplates.id));
      return rows.map(serialize);
    },

    /** Keeps what the tasks say and how far apart they are, never who did them or when. */
    async save(input: SaveTaskTemplateInput, context: MutationContext): Promise<TaskTemplate> {
      const { userId } = context.principal;
      return db.transaction(async (tx) => {
        const [project] = await tx
          .select()
          .from(taskProjects)
          .where(
            and(
              eq(taskProjects.id, input.projectId),
              eq(taskProjects.userId, userId),
              isNull(taskProjects.deletedAt),
            ),
          )
          .for("share");
        if (!project) throw new AppError("not_found", "The Project was not found.");
        // Each time a repeating task came around is its own row. A template keeps the first.
        const series = sql`coalesce(${reminders.taskSeriesId}, ${reminders.id})`;
        const rows = await tx
          .selectDistinctOn([series])
          .from(reminders)
          .where(
            and(
              eq(reminders.userId, userId),
              eq(reminders.taskProjectId, project.id),
              eq(reminders.kind, "task"),
              ne(reminders.taskLifecycle, "cancelled"),
              isNull(reminders.deletedAt),
            ),
          )
          .orderBy(series, asc(reminders.createdAt), asc(reminders.id))
          .limit(TASK_TEMPLATE_LIMIT + 1);
        if (rows.length > TASK_TEMPLATE_LIMIT)
          throw new AppError(
            "invalid_request",
            `A template holds up to ${TASK_TEMPLATE_LIMIT} tasks.`,
          );
        rows.sort(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
        );
        const zone = await planningZone(tx, userId);
        const due = new Map(
          rows.flatMap((row) =>
            row.dueAt ? [[row.id, localDateToIso(localDateAt(row.dueAt, zone))] as const] : [],
          ),
        );
        const first = [...due.values()].sort()[0];
        // A Project with a finish date counts back from it; any other counts from its first task.
        const from = project.targetDate ?? first;
        const tasks = rows.map((row): TaskTemplateItem => {
          const date = due.get(row.id);
          return {
            title: row.title,
            notes: row.notes,
            why: row.taskWhy,
            priority: row.priority,
            estimateMinutes: row.estimateMinutes,
            tags: row.tags,
            dueInDays: date && from ? daysBetween(from, date) : null,
            dueMinute: row.dueAt ? localMinute(row.dueAt, zone) : null,
          };
        });
        const [created] = await tx
          .insert(taskTemplates)
          .values({
            id: input.id,
            userId,
            name: input.name ?? project.name,
            notes: project.notes,
            why: project.why,
            anchor: project.targetDate ? "end" : first ? "start" : null,
            tasks,
          })
          .onConflictDoNothing({ target: taskTemplates.id })
          .returning();
        if (!created) return serialize(await findSaved(tx, userId, input.id));
        await audit(tx, context, {
          action: "task_template.created",
          after: auditState(created),
          before: null,
          entityId: created.id,
          entityType: "task_template",
        });
        return serialize(created);
      });
    },

    /** Edits reach later copies only. A Project already made from it never changes. */
    async update(
      id: string,
      { expectedRevision, deleted, ...changes }: UpdateTaskTemplateInput,
      context: MutationContext,
    ): Promise<TaskTemplate> {
      return db.transaction(async (tx) => {
        const before = await find(tx, context.principal.userId, id, true);
        if (before.revision !== expectedRevision)
          throw new AppError("conflict", "The template changed on another device. Reopen it.");
        const after = requireDatabaseRecord(
          (
            await tx
              .update(taskTemplates)
              .set({
                ...changes,
                ...(deleted === undefined ? {} : { deletedAt: deleted ? now() : null }),
                revision: before.revision + 1,
                updatedAt: now(),
              })
              .where(eq(taskTemplates.id, before.id))
              .returning()
          )[0],
          "The template could not be updated.",
        );
        await audit(tx, context, {
          action: deleted ? "task_template.deleted" : "task_template.updated",
          after: auditState(after),
          before: auditState(before),
          entityId: after.id,
          entityType: "task_template",
        });
        return serialize(after);
      });
    },

    /** Makes one independent Project with new tasks, all of it or none of it. */
    async copy(
      templateId: string,
      input: CopyTaskTemplateInput,
      context: MutationContext,
    ): Promise<TaskTemplateCopy> {
      const { userId } = context.principal;
      try {
        return await db.transaction(async (tx) => {
          await lockCopy(tx, userId, input.id);
          const [prior] = await tx
            .select()
            .from(taskTemplateCopies)
            .where(and(eq(taskTemplateCopies.userId, userId), eq(taskTemplateCopies.id, input.id)));
          if (prior) {
            if (
              prior.templateId !== templateId ||
              prior.listId !== input.listId ||
              prior.name !== input.name ||
              prior.date !== input.date
            )
              throw new AppError("conflict", "That copy was already made with other choices.");
            return serializeCopy(prior);
          }
          const template = await find(tx, userId, templateId);
          if (template.deletedAt) throw new AppError("not_found", "The template was not found.");
          if (input.date && !template.anchor)
            throw new AppError("invalid_request", "This template has no dates to plan from.");
          const [list] = await tx
            .select({ id: taskLists.id })
            .from(taskLists)
            .where(
              and(
                eq(taskLists.id, input.listId),
                eq(taskLists.userId, userId),
                eq(taskLists.availability, "active"),
                isNull(taskLists.deletedAt),
              ),
            )
            .for("share");
          if (!list) throw new AppError("not_found", "The destination task List was not found.");
          const zone = await planningZone(tx, userId);
          const at = now();
          const project = requireDatabaseRecord(
            (
              await tx
                .insert(taskProjects)
                .values({
                  userId,
                  listId: list.id,
                  name: input.name,
                  normalizedName: normalizeTaskContainerName(input.name),
                  notes: template.notes,
                  why: template.why,
                  targetDate: template.anchor === "end" ? input.date : null,
                })
                .returning()
            )[0],
            "The Project could not be created.",
          );
          const created = template.tasks.length
            ? await tx
                .insert(reminders)
                .values(
                  template.tasks.map((item, index) => {
                    const due = templateTaskDue(item, input.date, zone);
                    return {
                      userId,
                      createdByUserId: userId,
                      kind: "task" as const,
                      // Alerts are a choice for each new Project, not something a template repeats.
                      activeReminder: false,
                      title: item.title,
                      notes: item.notes,
                      taskWhy: item.why,
                      priority: item.priority,
                      estimateMinutes: item.estimateMinutes,
                      tags: item.tags,
                      dueAt: due ? new Date(due.dueAt) : null,
                      timezone: due ? zone : null,
                      status: "inbox" as const,
                      taskLifecycle: "open" as const,
                      taskRevision: 1,
                      taskListId: list.id,
                      taskProjectId: project.id,
                      // One millisecond apart, so the copy keeps the template's order.
                      createdAt: new Date(at.getTime() + index),
                    };
                  }),
                )
                .returning({ id: reminders.id, title: reminders.title })
            : [];
          const copy = requireDatabaseRecord(
            (
              await tx
                .insert(taskTemplateCopies)
                .values({
                  id: input.id,
                  userId,
                  templateId: template.id,
                  projectId: project.id,
                  listId: list.id,
                  name: input.name,
                  date: input.date,
                  taskIds: created.map((row) => row.id),
                })
                .returning()
            )[0],
            "The Project could not be created.",
          );
          await audit(tx, context, {
            action: "task_project.created",
            after: { name: project.name, templateId: template.id, taskCount: created.length },
            before: null,
            entityId: project.id,
            entityType: "task_project",
          });
          for (const task of created)
            await audit(tx, context, {
              action: "task.created",
              after: { title: task.title, projectId: project.id, revision: 1 },
              before: null,
              entityId: task.id,
              entityType: "task",
            });
          return serializeCopy(copy);
        });
      } catch (error) {
        if (isUniqueViolation(error, "task_projects_active_name_idx"))
          throw new AppError("conflict", "That List already has a Project with this name.");
        throw error;
      }
    },

    /** Takes back what is still untouched. Work the person did in the copy stays, in its Project. */
    async undoCopy(id: string, context: MutationContext): Promise<TaskTemplateUndo> {
      const { userId } = context.principal;
      return db.transaction(async (tx) => {
        await lockCopy(tx, userId, id);
        const [copy] = await tx
          .select()
          .from(taskTemplateCopies)
          .where(and(eq(taskTemplateCopies.userId, userId), eq(taskTemplateCopies.id, id)));
        if (!copy) throw new AppError("not_found", "The copy was not found.");
        if (copy.undo) return copy.undo;
        const [project] = await tx
          .select()
          .from(taskProjects)
          .where(and(eq(taskProjects.userId, userId), eq(taskProjects.id, copy.projectId)))
          .for("update");
        const at = now();
        const removed = copy.taskIds.length
          ? await tx
              .update(reminders)
              .set({ deletedAt: at, taskRevision: 2, updatedAt: at })
              .where(
                and(
                  eq(reminders.userId, userId),
                  inArray(reminders.id, copy.taskIds),
                  eq(reminders.taskRevision, 1),
                  eq(reminders.taskLifecycle, "open"),
                  isNull(reminders.deletedAt),
                ),
              )
              .returning({ id: reminders.id, title: reminders.title })
          : [];
        const kept = await tx.$count(
          reminders,
          and(
            eq(reminders.userId, userId),
            eq(reminders.taskProjectId, copy.projectId),
            isNull(reminders.deletedAt),
          ),
        );
        const projectRemoved =
          !!project && !project.deletedAt && project.revision === 1 && kept === 0;
        if (projectRemoved) {
          await tx
            .update(taskProjects)
            .set({ deletedAt: at, revision: project.revision + 1, updatedAt: at })
            .where(eq(taskProjects.id, project.id));
          await audit(tx, context, {
            action: "task_project.trashed",
            after: null,
            before: { name: project.name },
            entityId: project.id,
            entityType: "task_project",
          });
        }
        for (const task of removed)
          await audit(tx, context, {
            action: "task.trashed",
            after: null,
            before: { title: task.title },
            entityId: task.id,
            entityType: "task",
          });
        const undo = { removedTasks: removed.length, keptTasks: kept, projectRemoved };
        await tx
          .update(taskTemplateCopies)
          .set({ undo })
          .where(and(eq(taskTemplateCopies.userId, userId), eq(taskTemplateCopies.id, id)));
        return undo;
      });
    },
  };

  /** A retried save finds its own template; anyone else's id stays unknown to the caller. */
  async function findSaved(tx: Transaction, userId: string, id: string) {
    const [row] = await tx
      .select()
      .from(taskTemplates)
      .where(and(eq(taskTemplates.userId, userId), eq(taskTemplates.id, id)));
    if (!row) throw new AppError("conflict", "That template could not be saved. Try again.");
    return row;
  }
  async function lockCopy(tx: Transaction, userId: string, id: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`task-template-copy:${userId}:${id}`}, 0))`,
    );
  }
}
