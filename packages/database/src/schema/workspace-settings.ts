import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { timestamps } from "./columns.js";

// Account-owned workspace UI preferences. Domain records and execution policies retain their owners.
const workspacePreferenceColumns = () => ({
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  includeArchivedInSearch: boolean("include_archived_in_search").notNull().default(true),
  revision: integer("revision").notNull().default(1),
  ...timestamps,
});

export const calendarWorkspaceSettings = pgTable(
  "calendar_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    weekStartsOn: text("week_starts_on").notNull().default("sunday"),
    defaultEventDurationMinutes: integer("default_event_duration_minutes").notNull().default(60),
    calendarView: text("calendar_view")
      .$type<"auto" | "day" | "week" | "month">()
      .notNull()
      .default("auto"),
    showWeekends: boolean("show_weekends").notNull().default(true),
    // Null until the person chooses; the domain default applies (NOH-190).
    showTasksAndReminders: boolean("show_tasks_and_reminders"),
    autoFollowToday: boolean("auto_follow_today").notNull().default(true),
    snapToFollow: boolean("snap_to_follow").notNull().default(true),
    followSnapSensitivity: text("follow_snap_sensitivity")
      .$type<"precise" | "balanced" | "generous">()
      .notNull()
      .default("balanced"),
  },
  (table) => [
    check(
      "calendar_workspace_settings_view_check",
      sql`${table.calendarView} IN ('auto', 'day', 'week', 'month')`,
    ),
    check(
      "calendar_workspace_settings_snap_check",
      sql`${table.followSnapSensitivity} IN ('precise', 'balanced', 'generous')`,
    ),
    check(
      "calendar_workspace_settings_week_start_check",
      sql`${table.weekStartsOn} IN ('sunday', 'monday')`,
    ),
    check(
      "calendar_workspace_settings_duration_check",
      sql`${table.defaultEventDurationMinutes} BETWEEN 5 AND 1440`,
    ),
    check("calendar_workspace_settings_revision_check", sql`${table.revision} > 0`),
  ],
);

export const tasksWorkspaceSettings = pgTable(
  "tasks_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    defaultCaptureListId: uuid("default_capture_list_id"),
    showCompletedTasks: boolean("show_completed_tasks").notNull().default(false),
    taskSort: text("task_sort").notNull().default("default"),
    taskGroup: text("task_group").notNull().default("none"),
    taskRowDetails: text("task_row_details")
      .array()
      .notNull()
      .default(sql`ARRAY['estimate']::text[]`),
    taskContainerSort: text("task_container_sort").notNull().default("updated"),
    pinnedListIds: uuid("pinned_list_ids").array().notNull().default(sql`ARRAY[]::uuid[]`),
    pinnedProjectIds: uuid("pinned_project_ids").array().notNull().default(sql`ARRAY[]::uuid[]`),
  },
  (table) => [
    check("tasks_workspace_settings_revision_check", sql`${table.revision} > 0`),
    check(
      "tasks_workspace_settings_sort_check",
      sql`${table.taskSort} IN ('default', 'date', 'deadline', 'reserved', 'priority', 'newest', 'oldest', 'title', 'estimate')`,
    ),
    check(
      "tasks_workspace_settings_group_check",
      sql`${table.taskGroup} IN ('none', 'date', 'deadline', 'list', 'project')`,
    ),
    check(
      "tasks_workspace_settings_details_check",
      sql`${table.taskRowDetails} <@ ARRAY['estimate', 'tags', 'notes']::text[] AND cardinality(${table.taskRowDetails}) <= 3`,
    ),
    check(
      "tasks_workspace_settings_container_sort_check",
      sql`${table.taskContainerSort} IN ('updated', 'name', 'newest', 'target')`,
    ),
  ],
);

export const mailWorkspaceSettings = pgTable(
  "mail_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    mailConversationLayout: text("mail_conversation_layout").notNull().default("split"),
    mailListDensity: text("mail_list_density").notNull().default("comfortable"),
    swipeLeft: text("swipe_left").notNull().default("archive"),
    swipeRight: text("swipe_right").notNull().default("unread"),
    notifyNewMail: boolean("notify_new_mail").notNull().default(false),
    notifyAgentReply: boolean("notify_agent_reply").notNull().default(false),
    decisionTexts: boolean("decision_texts").notNull().default(false),
    notifySummary: boolean("notify_summary").notNull().default(false),
    mailListWidth: doublePrecision("mail_list_width").notNull().default(34),
  },
  (table) => [
    check(
      "mail_workspace_settings_layout_check",
      sql`${table.mailConversationLayout} IN ('split', 'single')`,
    ),
    check(
      "mail_workspace_settings_left_swipe_check",
      sql`${table.swipeLeft} IN ('archive','unread','snooze','star','none')`,
    ),
    check(
      "mail_workspace_settings_right_swipe_check",
      sql`${table.swipeRight} IN ('archive','unread','snooze','star','none')`,
    ),
    check("mail_workspace_settings_revision_check", sql`${table.revision} > 0`),
    check(
      "mail_workspace_settings_density_check",
      sql`${table.mailListDensity} IN ('compact', 'comfortable', 'expanded')`,
    ),
    check("mail_workspace_settings_width_check", sql`${table.mailListWidth} BETWEEN 5 AND 95`),
  ],
);

export const financesWorkspaceSettings = pgTable(
  "finances_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    spendAccountIds: uuid("spend_account_ids").array(),
    cashAccountIds: uuid("cash_account_ids").array(),
    investmentAccountIds: uuid("investment_account_ids").array(),
    /** The glance's chosen budget categories; null follows the largest flexible budgets. */
    financeGlanceCategoryIds: uuid("finance_glance_category_ids").array(),
    financeTransactionView: text("finance_transaction_view").notNull().default("table"),
    financeTransactionGroup: text("finance_transaction_group").notNull().default("none"),
    financeManualVisibility: text("finance_manual_visibility").notNull().default("auto"),
    financeSpendingView: text("finance_spending_view").notNull().default("list"),
    financeSpendingGrouping: text("finance_spending_grouping").notNull().default("auto"),
    financeSpendingIncludePending: boolean("finance_spending_include_pending")
      .notNull()
      .default(true),
    financeSpendingIncludeUncategorized: boolean("finance_spending_include_uncategorized")
      .notNull()
      .default(true),
    financeSpendingBasis: text("finance_spending_basis").notNull().default("personal_cost"),
    financeSpendingSubtractRefunds: boolean("finance_spending_subtract_refunds")
      .notNull()
      .default(true),
    financeSpendingPeriod: text("finance_spending_period").notNull().default("week"),
    financeRolloverFlexible: text("finance_rollover_flexible").notNull().default("reset"),
    financeRolloverGoals: text("finance_rollover_goals").notNull().default("carry_over"),
    financeRolloverSetAsides: text("finance_rollover_set_asides").notNull().default("carry_over"),
    financeRolloverLeftover: text("finance_rollover_leftover").notNull().default("savings"),
    // No foreign key: a removed goal stays chosen and month close falls back to savings.
    financeRolloverLeftoverGoalId: uuid("finance_rollover_leftover_goal_id"),
    financeRolloverOverrun: text("finance_rollover_overrun")
      .notNull()
      .default("lowest_priority_first"),
    financeCheckInDay: text("finance_check_in_day").notNull().default("sunday"),
  },
  (table) => [
    check("finances_workspace_settings_revision_check", sql`${table.revision} > 0`),
    check(
      "finances_manual_visibility_check",
      sql`${table.financeManualVisibility} IN ('auto','show','hide')`,
    ),
    check(
      "finances_spending_view_check",
      sql`${table.financeSpendingView} IN ('bubbles','list','trends','rhythm')`,
    ),
    check(
      "finances_spending_grouping_check",
      sql`${table.financeSpendingGrouping} IN ('auto','buckets','categories')`,
    ),
    check(
      "finances_spending_basis_check",
      sql`${table.financeSpendingBasis} IN ('personal_cost','full_outflow')`,
    ),
    check(
      "finances_spending_period_check",
      sql`${table.financeSpendingPeriod} IN ('today','week','month','custom')`,
    ),
    check(
      "finances_transaction_view_check",
      sql`${table.financeTransactionView} IN ('table', 'cards')`,
    ),
    check(
      "finances_transaction_group_check",
      sql`${table.financeTransactionGroup} IN ('none', 'date', 'category', 'merchant', 'direction', 'posting')`,
    ),
    check(
      "finances_rollover_modes_check",
      sql`${table.financeRolloverFlexible} IN ('reset','carry_over') AND ${table.financeRolloverGoals} IN ('reset','carry_over') AND ${table.financeRolloverSetAsides} IN ('reset','carry_over')`,
    ),
    check(
      "finances_rollover_leftover_check",
      sql`${table.financeRolloverLeftover} IN ('savings','goal')`,
    ),
    check(
      "finances_rollover_overrun_check",
      sql`${table.financeRolloverOverrun} IN ('lowest_priority_first','protect_goals')`,
    ),
    check(
      "finances_check_in_day_check",
      sql`${table.financeCheckInDay} IN ('sunday','monday','tuesday','wednesday','thursday','friday','saturday')`,
    ),
    check(
      "finances_glance_category_ids_check",
      sql`${table.financeGlanceCategoryIds} IS NULL OR cardinality(${table.financeGlanceCategoryIds}) <= 4`,
    ),
  ],
);
