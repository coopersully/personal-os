import {
  auditEvents,
  calendarWorkspaceSettings,
  type Database,
  financeAccounts,
  financeCategories,
  financeGoals,
  financesWorkspaceSettings,
  mailWorkspaceSettings,
  taskLists,
  taskProjects,
  tasksWorkspaceSettings,
} from "@personal-os/database";
import {
  financePreferenceAccountKinds,
  isFinanceGlanceFlexibleCategory,
  resolveWorkspaceSettings,
  type Workspace,
  type WorkspaceSettings,
  workspaceSettingsUpdateSchemas,
} from "@personal-os/domain";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { assertSettingsRevision, type SettingsMutationContext } from "../settings-save.js";
import { requireWorkspaceExecution } from "../workspace-execution.js";

const tables = {
  calendar: calendarWorkspaceSettings,
  tasks: tasksWorkspaceSettings,
  mail: mailWorkspaceSettings,
  finances: financesWorkspaceSettings,
};
export function createWorkspaceSettingsService(db: Database, now: () => Date = () => new Date()) {
  const read = async <W extends Workspace>(
    database: Database,
    userId: string,
    workspace: W,
  ): Promise<WorkspaceSettings<W>> => {
    const table = tables[workspace as Workspace];
    const [row] = await database.select().from(table).where(eq(table.userId, userId));
    return resolveWorkspaceSettings(workspace, row);
  };
  return {
    get: <W extends Workspace>(userId: string, workspace: W) => read(db, userId, workspace),
    async update<W extends Workspace>(
      workspace: W,
      value: unknown,
      context: SettingsMutationContext,
    ): Promise<WorkspaceSettings<W>> {
      const parsed = workspaceSettingsUpdateSchemas[workspace].safeParse(value);
      if (!parsed.success)
        throw new AppError(
          "invalid_request",
          "Preferences must be valid and belong to this workspace.",
        );
      const input = parsed.data;
      return db.transaction(async (tx) => {
        const userId = context.principal.userId;
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`workspace-settings:${workspace}:${userId}`}, 0))`,
        );
        await requireWorkspaceExecution(tx, context.principal, workspace, now());
        const table = tables[workspace as Workspace];
        const [row] = await tx.select().from(table).where(eq(table.userId, userId));
        const revision = row?.revision ?? 0;
        assertSettingsRevision(
          revision,
          input.expectedRevision,
          "These preferences changed. Reload and try again.",
        );
        const resolved = resolveWorkspaceSettings(workspace, { ...row, ...input.preferences });
        if (resolved.workspace === "tasks") {
          const changes = workspaceSettingsUpdateSchemas.tasks.parse(value).preferences;
          for (const [ids, source] of [
            [changes.pinnedListIds, taskLists],
            [changes.pinnedProjectIds, taskProjects],
          ] as const) {
            if (!ids?.length) continue;
            const owned = await tx
              .select({ id: source.id })
              .from(source)
              .where(and(eq(source.userId, userId), inArray(source.id, ids)));
            if (owned.length !== ids.length)
              throw new AppError(
                "invalid_request",
                "Pins must reference your own lists and projects.",
              );
          }
          if (changes.defaultCaptureListId) {
            const [list] = await tx
              .select({ id: taskLists.id })
              .from(taskLists)
              .where(
                and(
                  eq(taskLists.userId, userId),
                  eq(taskLists.id, changes.defaultCaptureListId),
                  eq(taskLists.availability, "active"),
                  isNull(taskLists.deletedAt),
                ),
              );
            if (!list)
              throw new AppError(
                "invalid_request",
                "Choose one of your active lists as the default capture list.",
              );
          }
        }
        if (resolved.workspace === "finances") {
          const changes = workspaceSettingsUpdateSchemas.finances.parse(value).preferences;
          for (const key of Object.keys(
            financePreferenceAccountKinds,
          ) as (keyof typeof financePreferenceAccountKinds)[]) {
            const kind = financePreferenceAccountKinds[key];
            const ids = changes[key];
            if (!ids?.length) continue;
            const owned = await tx
              .select({ id: financeAccounts.id })
              .from(financeAccounts)
              .where(
                and(
                  eq(financeAccounts.userId, userId),
                  inArray(financeAccounts.id, ids),
                  kind ? eq(financeAccounts.kind, kind) : undefined,
                ),
              );
            if (owned.length !== ids.length)
              throw new AppError(
                "invalid_request",
                "Choose your own eligible accounts for this view.",
              );
          }
          const glanceIds = changes.financeGlanceCategoryIds;
          if (glanceIds?.length) {
            const owned = await tx
              .select({
                id: financeCategories.id,
                group: financeCategories.group,
                slug: financeCategories.slug,
              })
              .from(financeCategories)
              .where(
                and(eq(financeCategories.userId, userId), inArray(financeCategories.id, glanceIds)),
              );
            if (
              owned.length !== glanceIds.length ||
              !owned.every((category) => isFinanceGlanceFlexibleCategory(category))
            )
              throw new AppError(
                "invalid_request",
                "Choose up to four of your own spending categories, not bills or fixed costs.",
              );
          }
          if (changes.financeRolloverLeftoverGoalId) {
            const [goal] = await tx
              .select({ id: financeGoals.id })
              .from(financeGoals)
              .where(
                and(
                  eq(financeGoals.userId, userId),
                  eq(financeGoals.id, changes.financeRolloverLeftoverGoalId),
                  eq(financeGoals.status, "active"),
                ),
              );
            if (!goal)
              throw new AppError(
                "invalid_request",
                "Choose one of your active goals for leftover.",
              );
          }
        }
        const common = { userId, revision: revision + 1, updatedAt: new Date() };
        // Narrowing on the discriminator keeps each persisted shape domain-owned.
        switch (resolved.workspace) {
          case "calendar": {
            const values = {
              ...common,
              ...resolved.preferences,
              // Stays unset until the person chooses, so the product default keeps applying.
              showTasksAndReminders:
                workspaceSettingsUpdateSchemas.calendar.parse(value).preferences
                  .showTasksAndReminders ??
                (row && "showTasksAndReminders" in row ? row.showTasksAndReminders : null),
            };
            await tx
              .insert(calendarWorkspaceSettings)
              .values(values)
              .onConflictDoUpdate({ target: calendarWorkspaceSettings.userId, set: values });
            break;
          }
          case "tasks": {
            const values = { ...common, ...resolved.preferences };
            await tx
              .insert(tasksWorkspaceSettings)
              .values(values)
              .onConflictDoUpdate({ target: tasksWorkspaceSettings.userId, set: values });
            break;
          }
          case "mail": {
            const values = { ...common, ...resolved.preferences };
            await tx
              .insert(mailWorkspaceSettings)
              .values(values)
              .onConflictDoUpdate({ target: mailWorkspaceSettings.userId, set: values });
            break;
          }
          case "finances": {
            const values = { ...common, ...resolved.preferences };
            await tx
              .insert(financesWorkspaceSettings)
              .values(values)
              .onConflictDoUpdate({ target: financesWorkspaceSettings.userId, set: values });
            break;
          }
        }
        const [persisted] = await tx.select().from(table).where(eq(table.userId, userId));
        await tx.insert(auditEvents).values(
          auditValues({
            action: "workspace.preferences_updated",
            before: row ?? null,
            after: persisted ?? null,
            entityId: userId,
            entityType: `${workspace}_workspace_settings`,
            ...context,
          }),
        );
        return resolveWorkspaceSettings(workspace, persisted);
      });
    },
  };
}
