import { isDeepStrictEqual } from "node:util";
import { auditEvents, type Database, goals, motives } from "@personal-os/database";
import {
  type CreateGoalInput,
  type CreateMotiveInput,
  type Goal,
  type GoalLinkInput,
  type GoalWrite,
  goalMeasureProgress,
  type Motive,
  type UpdateGoalInput,
  type UpdateMotiveInput,
} from "@personal-os/domain";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { requireDatabaseRecord } from "../database.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { addGoalLink, readGoalLinks, removeGoalLink } from "./goal-links.js";
import { serializeGoal, serializeMotive } from "./serializers.js";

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
  function receipt(userId: string, id: string, action: string) {
    return and(
      eq(auditEvents.userId, userId),
      eq(auditEvents.entityType, "goal"),
      eq(auditEvents.entityId, id),
      eq(auditEvents.action, action),
    );
  }
  const changed = () =>
    new AppError(
      "conflict",
      "This goal changed. Review the latest version before saving or deleting it.",
    );
  // The caller's snapshot must be provable. Progress, measure and status are a single decision.
  async function checkPatch(
    tx: Transaction,
    current: GoalRow,
    expected: string,
    patch: UpdateGoalInput,
  ) {
    if (current.updatedAt.toISOString() === expected) return;
    const history = await tx
      .select({ previous: auditEvents.before })
      .from(auditEvents)
      .where(
        and(
          receipt(current.userId, current.id, "goal.updated"),
          sql`${auditEvents.before} ->> 'updatedAt' = ${expected}`,
        ),
      )
      .limit(2);
    const old = history[0]?.previous;
    if (!old || history.length !== 1) throw changed();
    const keys = new Set(Object.keys(patch));
    const progressKeys = ["progress", "measure", "status"];
    if (progressKeys.some((k) => keys.has(k))) for (const key of progressKeys) keys.add(key);
    const latest = serializeGoal(current);
    for (const key of keys)
      if (!isDeepStrictEqual(old[key], latest[key as keyof Goal])) throw changed();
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
        // Audit snapshots are immutable, owner-scoped and indexed by entity. Reusing them avoids
        // a second store of private goal content. A deleted ID cannot resurrect a goal on retry.
        if (created && input.id) {
          const [deleted] = await tx
            .select({ id: auditEvents.id })
            .from(auditEvents)
            .where(receipt(userId, input.id, "goal.deleted"))
            .limit(1);
          if (deleted) throw changed();
        }
        if (!created) {
          // A retry finds its own goal; anyone else's id stays unknown to the caller.
          const [existing] = await tx
            .select()
            .from(goals)
            .where(and(eq(goals.id, input.id ?? ""), eq(goals.userId, userId)));
          const [event] = await tx
            .select({ original: auditEvents.after })
            .from(auditEvents)
            .where(receipt(userId, input.id ?? "", "goal.created"))
            .limit(1);
          const original = event?.original;
          const intent = {
            title: input.title,
            description: input.description,
            targetDate: input.targetDate,
            horizon: input.horizon ?? null,
            reviewCadence: input.reviewCadence ?? null,
            priority: input.priority ?? "medium",
            measure: input.measure ?? null,
            progress: input.measure ? goalMeasureProgress(input.measure) : input.progress,
          };
          if (
            !existing ||
            !original ||
            Object.entries(intent).some(([key, value]) => !isDeepStrictEqual(original[key], value))
          )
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
    async updateGoal(
      id: string,
      { expectedUpdatedAt, ...input }: GoalWrite,
      context: MutationContext,
    ): Promise<Goal> {
      const row = await db.transaction(async (tx) => {
        const before = await findGoal(id, context.principal.userId, tx, true);
        await checkPatch(tx, before, expectedUpdatedAt, input);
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
                updatedAt: new Date(Math.max(now().getTime(), before.updatedAt.getTime() + 1)),
              })
              .where(and(eq(goals.userId, before.userId), eq(goals.id, before.id)))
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
    async deleteGoal(
      id: string,
      expectedUpdatedAt: string,
      context: MutationContext,
    ): Promise<void> {
      await db.transaction(async (tx) => {
        const before = await findGoal(id, context.principal.userId, tx, true);
        if (before.updatedAt.toISOString() !== expectedUpdatedAt) throw changed();
        await tx.delete(goals).where(and(eq(goals.userId, before.userId), eq(goals.id, before.id)));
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
