import { z } from "zod";

export const workspaceSchema = z.enum(["calendar", "tasks", "mail", "finances"]);
export type Workspace = z.infer<typeof workspaceSchema>;

export const taskSortPreferenceSchema = z.enum([
  "default",
  "date",
  "deadline",
  "reserved",
  "priority",
  "newest",
  "oldest",
  "title",
  "estimate",
]);
export const taskGroupPreferenceSchema = z.enum(["none", "date", "deadline", "list", "project"]);
export const taskRowDetailsPreferenceSchema = z
  .array(z.enum(["estimate", "tags", "notes"]))
  .max(3)
  .refine((values) => new Set(values).size === values.length, "Choose each detail once.");
export const taskContainerSortPreferenceSchema = z.enum(["updated", "name", "newest", "target"]);
export const mailListDensityPreferenceSchema = z.enum(["compact", "comfortable", "expanded"]);
export const mailListWidthPreferenceSchema = z.number().finite().min(5).max(95);
export const financeTransactionViewPreferenceSchema = z.enum(["table", "cards"]);
export const financeTransactionGroupPreferenceSchema = z.enum([
  "none",
  "date",
  "category",
  "merchant",
  "direction",
  "posting",
]);
/** Whether a budget line's unspent money moves into next month or starts fresh. */
export const financeRolloverModeSchema = z.enum(["reset", "carry_over"]);
export type FinanceRolloverMode = z.infer<typeof financeRolloverModeSchema>;
/** Where unspent money that doesn't carry over goes when a month closes. */
export const financeRolloverLeftoverSchema = z.enum(["savings", "goal"]);
/** Which lines give way when a month runs over. Fixed bills and set-asides never do. */
export const financeRolloverOverrunSchema = z.enum(["lowest_priority_first", "protect_goals"]);
export const financeCheckInDaySchema = z.enum([
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
]);
export type FinanceCheckInDay = z.infer<typeof financeCheckInDaySchema>;
const ids = z
  .array(z.uuid())
  .max(100)
  .refine((values) => new Set(values).size === values.length, "Choose each item once.");
/** Up to four Finance categories the glance shows; null follows the largest flexible budgets. */
export const financeGlanceCategoryIdsPreferenceSchema = z
  .array(z.uuid())
  .max(4)
  .refine((values) => new Set(values).size === values.length, "Choose each item once.");
const common = { includeArchivedInSearch: z.boolean().default(true) };

/**
 * Whether Calendar shows dated tasks and reminders beside events until the person chooses
 * (NOH-190). Cooper decided on Dec 6, 2026 that they show by default, with a one-tap off switch.
 * This is the default's one source: an account that has not chosen stores nothing, so changing
 * this constant changes what it sees.
 */
export const calendarShowsTasksAndRemindersByDefault = true;
export const workspacePreferenceSchemas = {
  calendar: z
    .object({
      ...common,
      calendarView: z.enum(["auto", "day", "week", "month"]).default("auto"),
      showWeekends: z.boolean().default(true),
      autoFollowToday: z.boolean().default(true),
      snapToFollow: z.boolean().default(true),
      followSnapSensitivity: z.enum(["precise", "balanced", "generous"]).default("balanced"),
      weekStartsOn: z.enum(["sunday", "monday"]).default("sunday"),
      defaultEventDurationMinutes: z.number().int().min(5).max(1440).default(60),
      showTasksAndReminders: z.boolean().default(calendarShowsTasksAndRemindersByDefault),
    })
    .strict(),
  tasks: z
    .object({
      ...common,
      taskSort: taskSortPreferenceSchema.default("default"),
      taskGroup: taskGroupPreferenceSchema.default("none"),
      taskRowDetails: taskRowDetailsPreferenceSchema.default(["estimate"]),
      taskContainerSort: taskContainerSortPreferenceSchema.default("updated"),
      pinnedListIds: ids.default([]),
      pinnedProjectIds: ids.default([]),
      defaultCaptureListId: z.uuid().nullable().default(null),
      showCompletedTasks: z.boolean().default(false),
    })
    .strict(),
  mail: z
    .object({
      ...common,
      mailConversationLayout: z.enum(["split", "single"]).default("split"),
      mailListDensity: mailListDensityPreferenceSchema.default("comfortable"),
      swipeLeft: z.enum(["archive", "unread", "snooze", "star", "none"]).default("archive"),
      swipeRight: z.enum(["archive", "unread", "snooze", "star", "none"]).default("unread"),
      notifyNewMail: z.boolean().default(false),
      notifyAgentReply: z.boolean().default(false),
      decisionTexts: z.boolean().default(false),
      notifySummary: z.boolean().default(false),
      mailListWidth: mailListWidthPreferenceSchema.default(34),
    })
    .strict(),
  finances: z
    .object({
      ...common,
      financeTransactionView: financeTransactionViewPreferenceSchema.default("table"),
      financeManualVisibility: z.enum(["auto", "show", "hide"]).default("auto"),
      financeSpendingView: z.enum(["bubbles", "list", "trends", "rhythm"]).default("list"),
      financeSpendingGrouping: z.enum(["auto", "buckets", "categories"]).default("auto"),
      financeSpendingIncludePending: z.boolean().default(true),
      financeSpendingIncludeUncategorized: z.boolean().default(true),
      financeSpendingBasis: z.enum(["personal_cost", "full_outflow"]).default("personal_cost"),
      financeSpendingSubtractRefunds: z.boolean().default(true),
      financeSpendingPeriod: z.enum(["today", "week", "month", "custom"]).default("week"),
      financeTransactionGroup: financeTransactionGroupPreferenceSchema.default("none"),
      // null follows all eligible accounts; [] is an explicit empty selection.
      spendAccountIds: ids.nullable().default(null),
      cashAccountIds: ids.nullable().default(null),
      investmentAccountIds: ids.nullable().default(null),
      financeGlanceCategoryIds: financeGlanceCategoryIdsPreferenceSchema.nullable().default(null),
      financeRolloverFlexible: financeRolloverModeSchema.default("reset"),
      financeRolloverGoals: financeRolloverModeSchema.default("carry_over"),
      financeRolloverSetAsides: financeRolloverModeSchema.default("carry_over"),
      financeRolloverLeftover: financeRolloverLeftoverSchema.default("savings"),
      // The goal leftover goes to when financeRolloverLeftover is "goal"; savings when it's gone.
      financeRolloverLeftoverGoalId: z.uuid().nullable().default(null),
      financeRolloverOverrun: financeRolloverOverrunSchema.default("lowest_priority_first"),
      financeCheckInDay: financeCheckInDaySchema.default("sunday"),
    })
    .strict(),
};
export type WorkspacePreferencesMap = {
  [W in Workspace]: z.infer<(typeof workspacePreferenceSchemas)[W]>;
};
export type WorkspacePreferences<W extends Workspace = Workspace> = WorkspacePreferencesMap[W];
export type CalendarWorkspacePreferences = WorkspacePreferences<"calendar">;
export type TasksWorkspacePreferences = WorkspacePreferences<"tasks">;
export type MailWorkspacePreferences = WorkspacePreferences<"mail">;
export type FinancesWorkspacePreferences = WorkspacePreferences<"finances">;

const revision = z.number().int().min(0);
export const workspaceSettingsSchema = z.discriminatedUnion("workspace", [
  z.object({
    workspace: z.literal("calendar"),
    revision,
    preferences: workspacePreferenceSchemas.calendar,
  }),
  z.object({
    workspace: z.literal("tasks"),
    revision,
    preferences: workspacePreferenceSchemas.tasks,
  }),
  z.object({
    workspace: z.literal("mail"),
    revision,
    preferences: workspacePreferenceSchemas.mail,
  }),
  z.object({
    workspace: z.literal("finances"),
    revision,
    preferences: workspacePreferenceSchemas.finances,
  }),
]);
export type WorkspaceSettings<W extends Workspace = Workspace> = Extract<
  z.infer<typeof workspaceSettingsSchema>,
  { workspace: W }
>;

function updateSchema<S extends Record<string, z.ZodDefault<z.ZodType>>>(shape: S) {
  type Fields = { [K in keyof S]: z.ZodOptional<S[K]["def"]["innerType"]> };
  // Defaults belong to reads only: omitted PATCH fields must remain omitted.
  const fields = Object.fromEntries(
    Object.entries(shape).map(([key, value]) => [key, value.removeDefault().optional()]),
  ) as Fields;
  return z.object({ expectedRevision: revision, preferences: z.object(fields).strict() }).strict();
}
export const workspaceSettingsUpdateSchemas = {
  calendar: updateSchema(workspacePreferenceSchemas.calendar.shape),
  tasks: updateSchema(workspacePreferenceSchemas.tasks.shape),
  mail: updateSchema(workspacePreferenceSchemas.mail.shape),
  finances: updateSchema(workspacePreferenceSchemas.finances.shape),
};
export const updateWorkspaceSettingsSchema = z.union([
  workspaceSettingsUpdateSchemas.calendar,
  workspaceSettingsUpdateSchemas.tasks,
  workspaceSettingsUpdateSchemas.mail,
  workspaceSettingsUpdateSchemas.finances,
]);
export type UpdateWorkspaceSettings<W extends Workspace = Workspace> = {
  expectedRevision: number;
  preferences: { [K in keyof WorkspacePreferences<W>]?: WorkspacePreferences<W>[K] | undefined };
};

export function getDefaultWorkspacePreferences<W extends Workspace>(
  workspace: W,
): WorkspacePreferences<W> {
  return workspacePreferenceSchemas[workspace].parse({}) as WorkspacePreferences<W>;
}
/** Persisted rows include metadata; only this workspace's preference columns enter the result. */
export function resolveWorkspaceSettings<W extends Workspace>(
  workspace: W,
  row?: Record<string, unknown>,
): WorkspaceSettings<W> {
  // Earlier releases allowed repeated row-detail values. Preserve their set meaning on read;
  // new PATCH requests still reject duplicates rather than silently accepting them.
  const preferences =
    workspace === "tasks" && Array.isArray(row?.taskRowDetails)
      ? { ...row, taskRowDetails: [...new Set(row.taskRowDetails)] }
      : workspace === "calendar" && row?.showTasksAndReminders === null
        ? // Not chosen yet: the product default applies.
          { ...row, showTasksAndReminders: undefined }
        : row;
  return {
    workspace,
    revision: row?.revision ?? 0,
    preferences: workspacePreferenceSchemas[workspace].strip().parse(preferences ?? {}),
  } as WorkspaceSettings<W>;
}

export const calendarWorkspacePreferencesSchema = workspacePreferenceSchemas.calendar;
export const tasksWorkspacePreferencesSchema = workspacePreferenceSchemas.tasks;
export const mailWorkspacePreferencesSchema = workspacePreferenceSchemas.mail;
export const financesWorkspacePreferencesSchema = workspacePreferenceSchemas.finances;
