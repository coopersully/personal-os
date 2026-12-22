import { auditEvents, type Database, goals, motives } from "@personal-os/database";
import {
  type CreateGoalInput,
  type CreateMotiveInput,
  type Goal,
  type GoalLinkInput,
  goalMeasureProgress,
  type Motive,
  type UpdateGoalInput,
  type UpdateMotiveInput,
} from "@personal-os/domain";
import { and, asc, desc, eq } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { requireDatabaseRecord } from "./database.js";
import { AppError } from "./errors.js";
import { serializeGoal, serializeMotive } from "./goal-serializers.js";
import { addGoalLink, readGoalLinks, removeGoalLink } from "./goals/goal-links.js";
import type { Principal } from "./types.js";

type MutationContext = { principal: Principal; requestId: string };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type GoalRow = typeof goals.$inferSelect;
type Options = { db: Database; now: () => Date };

export function createGoalsService({ db, now }: Options) {
  async function findGoal(
    id: string,
    userId: string,
    tx: Database | Transaction = db,
    lock = false,
  ) {
    const query = tx
      .select()
      .from(goals)
      .where(and(eq(goals.id, id), eq(goals.userId, userId)));
    const [goal] = await (lock ? query.for("update") : query);
    if (!goal) throw new AppError("not_found", "The goal was not found.");
    return goal;
  }
  async function view(row: GoalRow, principal: Principal): Promise<Goal> {
    const links = await readGoalLinks(db, principal, row.id);
    return serializeGoal(row, {
      items: links.byGoal.get(row.id) ?? [],
      complete: links.complete,
    });
  }
  async function findMotive(id: string, userId: string) {
    const [motive] = await db
      .select()
      .from(motives)
      .where(and(eq(motives.id, id), eq(motives.userId, userId)));
    if (!motive) throw new AppError("not_found", "The motive was not found.");
    return motive;
  }
  async function auditLink(
    tx: Transaction,
    action: "goal.linked" | "goal.unlinked",
    goalId: string,
    { kind, targetId }: GoalLinkInput,
    context: MutationContext,
  ) {
    const link = { kind, targetId };
    await tx.insert(auditEvents).values(
      auditValues({
        action,
        after: action === "goal.linked" ? link : null,
        before: action === "goal.linked" ? null : link,
        entityId: goalId,
        entityType: "goal",
        ...context,
      }),
    );
  }
  return {
    async listGoals(principal: Principal): Promise<Goal[]> {
      const rows = await db
        .select()
        .from(goals)
        .where(eq(goals.userId, principal.userId))
        .orderBy(asc(goals.status), asc(goals.targetDate), desc(goals.createdAt));
      const links = await readGoalLinks(db, principal);
      return rows.map((row) =>
        serializeGoal(row, { items: links.byGoal.get(row.id) ?? [], complete: links.complete }),
      );
    },
    async createGoal(input: CreateGoalInput, context: MutationContext): Promise<Goal> {
      const { userId } = context.principal;
      const row = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(goals)
          .values({
            ...input,
            userId,
            progress: input.measure ? goalMeasureProgress(input.measure) : input.progress,
          })
          .onConflictDoNothing({ target: goals.id })
          .returning();
        if (!created) {
          // A retry finds its own goal; anyone else's id stays unknown to the caller.
          const [existing] = await tx
            .select()
            .from(goals)
            .where(and(eq(goals.id, input.id ?? ""), eq(goals.userId, userId)));
          if (existing?.title !== input.title)
            throw new AppError("conflict", "That goal could not be created. Try again.");
          return existing;
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "goal.created",
            after: serializeGoal(created),
            before: null,
            entityId: created.id,
            entityType: "goal",
            ...context,
          }),
        );
        return created;
      });
      return view(row, context.principal);
    },
    async updateGoal(id: string, input: UpdateGoalInput, context: MutationContext): Promise<Goal> {
      const row = await db.transaction(async (tx) => {
        const before = await findGoal(id, context.principal.userId, tx, true);
        const measure = input.measure === undefined ? before.measure : input.measure;
        // The measure is the one source of a measured goal's progress.
        if (measure && input.progress !== undefined)
          throw new AppError(
            "invalid_request",
            "This goal is measured. Update the current amount in its measure instead.",
          );
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(goals)
              .set({
                ...input,
                ...(input.measure ? { progress: goalMeasureProgress(input.measure) } : {}),
                updatedAt: now(),
              })
              .where(eq(goals.id, before.id))
              .returning()
          )[0],
          "The goal could not be updated.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "goal.updated",
            after: serializeGoal(updated),
            before: serializeGoal(before),
            entityId: updated.id,
            entityType: "goal",
            ...context,
          }),
        );
        return updated;
      });
      return view(row, context.principal);
    },
    async linkGoal(id: string, input: GoalLinkInput, context: MutationContext): Promise<Goal> {
      const row = await db.transaction(async (tx) => {
        const goal = await findGoal(id, context.principal.userId, tx);
        const added = await addGoalLink(tx, context.principal, goal.id, input);
        if (added) await auditLink(tx, "goal.linked", goal.id, input, context);
        return goal;
      });
      return view(row, context.principal);
    },
    async unlinkGoal(id: string, input: GoalLinkInput, context: MutationContext): Promise<Goal> {
      const row = await db.transaction(async (tx) => {
        const goal = await findGoal(id, context.principal.userId, tx);
        const removed = await removeGoalLink(tx, context.principal, goal.id, input);
        if (removed) await auditLink(tx, "goal.unlinked", goal.id, input, context);
        return goal;
      });
      return view(row, context.principal);
    },
    async deleteGoal(id: string, context: MutationContext): Promise<void> {
      const before = await findGoal(id, context.principal.userId);
      await db.transaction(async (tx) => {
        await tx.delete(goals).where(eq(goals.id, before.id));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "goal.deleted",
            after: null,
            before: serializeGoal(before),
            entityId: before.id,
            entityType: "goal",
            ...context,
          }),
        );
      });
    },
    async listMotives(userId: string): Promise<Motive[]> {
      return (
        await db
          .select()
          .from(motives)
          .where(eq(motives.userId, userId))
          .orderBy(desc(motives.isActive), desc(motives.createdAt))
      ).map(serializeMotive);
    },
    async createMotive(input: CreateMotiveInput, context: MutationContext): Promise<Motive> {
      const row = await db.transaction(async (tx) => {
        const created = requireDatabaseRecord(
          (
            await tx
              .insert(motives)
              .values({ ...input, userId: context.principal.userId })
              .returning()
          )[0],
          "The motive could not be created.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "motive.created",
            after: serializeMotive(created),
            before: null,
            entityId: created.id,
            entityType: "motive",
            ...context,
          }),
        );
        return created;
      });
      return serializeMotive(row);
    },
    async updateMotive(
      id: string,
      input: UpdateMotiveInput,
      context: MutationContext,
    ): Promise<Motive> {
      const before = await findMotive(id, context.principal.userId);
      const row = await db.transaction(async (tx) => {
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(motives)
              .set({ ...input, updatedAt: now() })
              .where(eq(motives.id, before.id))
              .returning()
          )[0],
          "The motive could not be updated.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "motive.updated",
            after: serializeMotive(updated),
            before: serializeMotive(before),
            entityId: updated.id,
            entityType: "motive",
            ...context,
          }),
        );
        return updated;
      });
      return serializeMotive(row);
    },
    async deleteMotive(id: string, context: MutationContext): Promise<void> {
      const before = await findMotive(id, context.principal.userId);
      await db.transaction(async (tx) => {
        await tx.delete(motives).where(eq(motives.id, before.id));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "motive.deleted",
            after: null,
            before: serializeMotive(before),
            entityId: before.id,
            entityType: "motive",
            ...context,
          }),
        );
      });
    },
  };
}
