import { describe, expect, it } from "vitest";
import {
  calendarShowsTasksAndRemindersByDefault,
  getDefaultWorkspacePreferences,
  resolveWorkspaceSettings,
  workspacePreferenceSchemas,
  workspaceSettingsSchema,
  workspaceSettingsUpdateSchemas,
} from "./workspace-settings.js";

describe("workspace settings contracts", () => {
  it("resolves only the owning workspace's defaults", () => {
    expect(getDefaultWorkspacePreferences("mail")).toEqual({
      includeArchivedInSearch: true,
      mailConversationLayout: "split",
      mailListDensity: "comfortable",
      mailListWidth: 34,
      swipeLeft: "archive",
      swipeRight: "unread",
      notifyNewMail: false,
      notifyAgentReply: false,
      decisionTexts: false,
      notifySummary: false,
    });
    expect(getDefaultWorkspacePreferences("finances")).toEqual({
      includeArchivedInSearch: true,
      financeTransactionView: "table",
      financeManualVisibility: "auto",
      financeSpendingView: "list",
      financeSpendingGrouping: "auto",
      financeSpendingIncludePending: true,
      financeSpendingIncludeUncategorized: true,
      financeSpendingBasis: "personal_cost",
      financeSpendingSubtractRefunds: true,
      financeSpendingPeriod: "week",
      financeTransactionGroup: "none",
      spendAccountIds: null,
      cashAccountIds: null,
      investmentAccountIds: null,
      financeGlanceCategoryIds: null,
      financeRolloverFlexible: "reset",
      financeRolloverGoals: "carry_over",
      financeRolloverSetAsides: "carry_over",
      financeRolloverLeftover: "savings",
      financeRolloverLeftoverGoalId: null,
      financeRolloverOverrun: "lowest_priority_first",
      financeCheckInDay: "sunday",
    });
    expect(
      resolveWorkspaceSettings("finances", { financeSpendingView: "bubbles" }).preferences
        .financeSpendingView,
    ).toBe("bubbles");
    expect(getDefaultWorkspacePreferences("calendar")).toMatchObject({
      weekStartsOn: "sunday",
      defaultEventDurationMinutes: 60,
    });
    expect(getDefaultWorkspacePreferences("tasks")).toMatchObject({
      defaultCaptureListId: null,
      showCompletedTasks: false,
    });
  });
  it("rejects fields owned by another workspace and keeps PATCH omission distinct from defaults", () => {
    expect(
      workspaceSettingsUpdateSchemas.mail.safeParse({
        expectedRevision: 0,
        preferences: { calendarView: "day" },
      }).success,
    ).toBe(false);
    expect(
      workspaceSettingsUpdateSchemas.tasks.parse({
        expectedRevision: 1,
        preferences: { taskGroup: "date" },
      }).preferences,
    ).toEqual({ taskGroup: "date" });
    expect(
      workspaceSettingsSchema.safeParse({
        workspace: "mail",
        revision: 0,
        preferences: getDefaultWorkspacePreferences("calendar"),
      }).success,
    ).toBe(false);
  });
  it("uses one default for tasks and reminders in Calendar until the account chooses", () => {
    expect(getDefaultWorkspacePreferences("calendar").showTasksAndReminders).toBe(
      calendarShowsTasksAndRemindersByDefault,
    );
    expect(
      resolveWorkspaceSettings("calendar", { showTasksAndReminders: null }).preferences
        .showTasksAndReminders,
    ).toBe(calendarShowsTasksAndRemindersByDefault);
    expect(
      resolveWorkspaceSettings("calendar", { showTasksAndReminders: true }).preferences
        .showTasksAndReminders,
    ).toBe(true);
    expect(
      workspaceSettingsUpdateSchemas.calendar.parse({
        expectedRevision: 0,
        preferences: { showTasksAndReminders: false },
      }).preferences,
    ).toEqual({ showTasksAndReminders: false });
  });
  it("reads legacy repeated row details without changing their meaning", () => {
    expect(
      resolveWorkspaceSettings("tasks", { revision: 2, taskRowDetails: ["estimate", "estimate"] })
        .preferences.taskRowDetails,
    ).toEqual(["estimate"]);
  });
  it("preserves explicit empty selections, rejects duplicate sets and invalid durations", () => {
    expect(
      workspacePreferenceSchemas.finances.parse({ spendAccountIds: [] }).spendAccountIds,
    ).toEqual([]);
    expect(
      workspacePreferenceSchemas.tasks.safeParse({ taskRowDetails: ["estimate", "estimate"] })
        .success,
    ).toBe(false);
    expect(
      workspacePreferenceSchemas.calendar.safeParse({ defaultEventDurationMinutes: 0 }).success,
    ).toBe(false);
    const glanceId = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    expect(
      workspaceSettingsUpdateSchemas.finances.safeParse({
        expectedRevision: 0,
        preferences: { financeGlanceCategoryIds: [1, 2, 3, 4].map(glanceId) },
      }).success,
    ).toBe(true);
    for (const financeGlanceCategoryIds of [
      [1, 2, 3, 4, 5].map(glanceId),
      [glanceId(1), glanceId(1)],
    ])
      expect(
        workspaceSettingsUpdateSchemas.finances.safeParse({
          expectedRevision: 0,
          preferences: { financeGlanceCategoryIds },
        }).success,
      ).toBe(false);
  });
});

it("adds Spending defaults without resetting existing account/transaction preferences or PATCH omissions", () => {
  const legacy = resolveWorkspaceSettings("finances", {
    revision: 7,
    spendAccountIds: [],
    financeTransactionView: "cards",
    financeTransactionGroup: "category",
  });
  expect(legacy.preferences).toMatchObject({
    spendAccountIds: [],
    financeTransactionView: "cards",
    financeTransactionGroup: "category",
    financeSpendingView: "list",
    financeSpendingGrouping: "auto",
    financeSpendingIncludePending: true,
  });
  const update = workspaceSettingsUpdateSchemas.finances.parse({
    expectedRevision: 7,
    preferences: { financeSpendingIncludePending: false },
  });
  expect(update.preferences).toEqual({ financeSpendingIncludePending: false });
  expect(
    workspaceSettingsUpdateSchemas.finances.safeParse({
      expectedRevision: 7,
      preferences: { financeSpendingView: "rhythm" },
    }).success,
  ).toBe(true);
});

it("preserves explicit manual visibility with revisioned omitted-field updates", () => {
  const settings = resolveWorkspaceSettings("finances", {
    revision: 3,
    financeManualVisibility: "hide",
    spendAccountIds: [],
  });
  expect(settings.preferences.financeManualVisibility).toBe("hide");
  expect(
    workspaceSettingsUpdateSchemas.finances.parse({
      expectedRevision: 3,
      preferences: { financeSpendingView: "rhythm" },
    }).preferences,
  ).toEqual({ financeSpendingView: "rhythm" });
  expect(
    workspaceSettingsUpdateSchemas.finances.parse({
      expectedRevision: 3,
      preferences: { financeManualVisibility: "show" },
    }).preferences,
  ).toEqual({ financeManualVisibility: "show" });
});
