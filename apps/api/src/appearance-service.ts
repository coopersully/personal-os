import {
  auditEvents,
  calendars,
  type Database,
  financeAccounts,
  financeBudgetBuckets,
  financeCategories,
  financeGoals,
  goals,
  habits,
  managedMailLists,
  recordAppearances,
  ritualDefinitions,
  taskLists,
  taskProjects,
} from "@personal-os/database";
import type {
  AccessScope,
  Appearance,
  AppearanceKind,
  setAppearanceInputSchema,
} from "@personal-os/domain";
import { and, asc, eq } from "drizzle-orm";
import type { z } from "zod";
import { auditValues } from "./audit.js";
import { requireDatabaseRecord } from "./database.js";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

/** Where each kind of record lives. Every table here keys its rows by `id` and `userId`. */
const recordTables = {
  task_list: taskLists,
  task_project: taskProjects,
  goal: goals,
  habit: habits,
  ritual: ritualDefinitions,
  calendar: calendars,
  finance_category: financeCategories,
  budget_bucket: financeBudgetBuckets,
  finance_goal: financeGoals,
  finance_account: financeAccounts,
  mail_list: managedMailLists,
} as const satisfies Record<AppearanceKind, unknown>;

/** The access that covers each kind, so an account sees and changes only its own workspaces. */
const kindScopes = {
  task_list: "tasks:read",
  task_project: "tasks:read",
  goal: "goals:read",
  habit: "tracking:read",
  ritual: "today:read",
  calendar: "calendar:read",
  finance_category: "finances:read",
  budget_bucket: "finances:read",
  finance_goal: "finances:read",
  finance_account: "finances:read",
  mail_list: "mail:read",
} as const satisfies Record<AppearanceKind, AccessScope>;
/** An agent also needs the workspace's change access to restyle something in it. */
const changeScope = (kind: AppearanceKind): AccessScope =>
  kind === "ritual"
    ? "tracking:write"
    : (kindScopes[kind].replace(":read", ":write") as AccessScope);
const covers = (principal: Principal, kind: AppearanceKind) =>
  principal.scopes.has(kindScopes[kind]);

type MutationContext = { principal: Principal; requestId: string };
type Row = typeof recordAppearances.$inferSelect;

const look = (row: Row) => ({ icon: row.icon, color: row.color, description: row.description });
const serialize = (row: Row): Appearance => ({
  kind: row.kind,
  recordId: row.recordId,
  ...look(row),
  updatedAt: row.updatedAt.toISOString(),
});

export function createAppearanceService({ db, now }: { db: Database; now: () => Date }) {
  return {
    async list(principal: Principal): Promise<Appearance[]> {
      const rows = await db
        .select()
        .from(recordAppearances)
        .where(eq(recordAppearances.userId, principal.userId))
        .orderBy(asc(recordAppearances.kind), asc(recordAppearances.recordId));
      return rows.filter((row) => covers(principal, row.kind)).map(serialize);
    },

    /** Changes only the fields given, so an icon picked on one device keeps a color set on another. */
    async set(
      kind: AppearanceKind,
      recordId: string,
      input: z.output<typeof setAppearanceInputSchema>,
      { principal, requestId }: MutationContext,
    ): Promise<Appearance> {
      if (!covers(principal, kind))
        throw new AppError("forbidden", "This account cannot change that item.");
      if (principal.actorType !== "user" && !principal.scopes.has(changeScope(kind)))
        throw new AppError("forbidden", `This token requires the ${changeScope(kind)} scope.`);
      return db.transaction(async (tx) => {
        const table = recordTables[kind];
        const [owned] = await tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.id, recordId), eq(table.userId, principal.userId)))
          .limit(1);
        if (!owned) throw new AppError("not_found", "This item is no longer available.");
        const key = and(
          eq(recordAppearances.userId, principal.userId),
          eq(recordAppearances.kind, kind),
          eq(recordAppearances.recordId, recordId),
        );
        const [before] = await tx.select().from(recordAppearances).where(key).for("update");
        const [saved] = await tx
          .insert(recordAppearances)
          .values({ userId: principal.userId, kind, recordId, ...input })
          .onConflictDoUpdate({
            target: [recordAppearances.userId, recordAppearances.kind, recordAppearances.recordId],
            set: { ...input, updatedAt: now() },
          })
          .returning();
        const row = requireDatabaseRecord(saved, "Appearance was not saved");
        await tx.insert(auditEvents).values(
          auditValues({
            action: "appearance.updated",
            entityType: kind,
            entityId: recordId,
            before: before ? look(before) : null,
            after: look(row),
            principal,
            requestId,
          }),
        );
        return serialize(row);
      });
    },
  };
}
