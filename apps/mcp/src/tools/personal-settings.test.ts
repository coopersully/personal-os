import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type AccessScope,
  accessScopeSchema,
  calendarHostScopes,
  coordinatorHostScopes,
  tasksHostScopes,
} from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";
import {
  availableToolNames,
  type PersonalOsToolDefinition,
  personalOsToolCatalog,
} from "../tool-catalog.js";

const id = "11111111-1111-4111-8111-111111111111";

async function connect(api: Record<string, unknown>) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(accessScopeSchema.options),
    readOnly: false,
    timeZone: "UTC",
  });
  const client = new Client({ name: "settings-test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  onTestFinished(async () => {
    await client.close();
    await server.close();
  });
  return async (name: string, args: Record<string, unknown> = {}) => {
    const output = await client.callTool({ name, arguments: args });
    expect(output.isError, JSON.stringify(output.content)).not.toBe(true);
    return (output.structuredContent as { result: unknown }).result;
  };
}

it("changes only the Today settings given, each at the dashboard's next revision", async () => {
  let revision = 5;
  const bump = async () => {
    revision += 1;
  };
  const api = {
    getTodaySetup: vi.fn(async () => ({
      morningBriefing: { enabled: true, minute: 450 },
      decisionAlerts: { enabled: false },
    })),
    getTodayDashboard: vi.fn(async () => ({
      date: "2026-12-25",
      revision,
      morningHour: 8,
      weeklyReviewEnabled: true,
      slots: ["weather", null],
      preferences: {},
    })),
    updateMorningBriefing: vi.fn(async () => ({})),
    updateDecisionAlerts: vi.fn(async () => ({})),
    updateMorningTime: vi.fn(bump),
    updateTodayPreference: vi.fn(bump),
  };
  const call = await connect(api);
  expect(await call("get_today_settings")).toEqual({
    morningBriefing: { enabled: true, time: "07:30" },
    decisionAlerts: false,
    dayStartsAtHour: 8,
    weeklyReview: true,
    cards: { shown: ["weather"], preferences: {} },
  });
  await call("update_today_settings", { morningBriefing: { time: "06:45" } });
  expect(api.updateMorningBriefing).toHaveBeenCalledWith({ minute: 405 });
  expect(api.updateDecisionAlerts).not.toHaveBeenCalled();
  expect(api.updateMorningTime).not.toHaveBeenCalled();
  await call("update_today_settings", {
    morningBriefing: { enabled: false },
    decisionAlerts: true,
    dayStartsAtHour: 7,
    weeklyReview: false,
    card: { card: "weather", action: "pin", slot: 0 },
  });
  expect(api.updateMorningBriefing).toHaveBeenLastCalledWith({ enabled: false });
  expect(api.updateDecisionAlerts).toHaveBeenCalledWith({ enabled: true });
  const date = "2026-12-25";
  expect(api.updateMorningTime).toHaveBeenCalledWith({ date, revision: 5, morningHour: 7 });
  expect(api.updateTodayPreference.mock.calls).toEqual([
    [{ date, revision: 6, weeklyReviewEnabled: false }],
    [{ date, revision: 7, card: "weather", action: "pin", slot: 0 }],
  ]);
});

it("keeps the reminder setting that was not mentioned", async () => {
  const api = {
    getActiveReminderPreferences: vi.fn(async () => ({
      defaultActiveReminder: false,
      defaultTaskActiveReminder: false,
      defaultReminderActiveReminder: true,
      revision: 3,
    })),
    saveActiveReminderPreferences: vi.fn(async () => ({})),
  };
  const call = await connect(api);
  await call("get_reminder_settings");
  await call("update_reminder_settings", { newTasks: true });
  await call("update_reminder_settings", { newReminders: false });
  expect(api.saveActiveReminderPreferences.mock.calls).toEqual([
    [
      {
        defaultTaskActiveReminder: true,
        defaultReminderActiveReminder: true,
        expectedRevision: 3,
      },
    ],
    [
      {
        defaultTaskActiveReminder: false,
        defaultReminderActiveReminder: false,
        expectedRevision: 3,
      },
    ],
  ]);
});

it("sets one record's look and answers a time suggestion at the revision it has now", async () => {
  const api = {
    listAppearances: vi.fn(async () => []),
    setAppearance: vi.fn(async () => ({})),
    listScheduleProposals: vi.fn(async () => [{ id }]),
    getScheduleProposal: vi.fn(async () => ({ id, decisionRevision: "2" })),
    answerScheduleProposal: vi.fn(async () => ({})),
    undoScheduleProposal: vi.fn(async () => ({})),
  };
  const call = await connect(api);
  expect(await call("list_icons_and_colors")).toEqual({ items: [] });
  await call("set_icon_and_color", { kind: "goal", id, icon: "running", color: null });
  expect(api.setAppearance).toHaveBeenCalledWith("goal", id, { icon: "running", color: null });

  const workspace = "tasks";
  expect(await call("list_schedule_suggestions", { workspace })).toEqual({ suggestions: [{ id }] });
  for (const answer of ["yes", "no", "undo"])
    await call("answer_schedule_suggestion", { workspace, id, answer });
  expect(api.answerScheduleProposal.mock.calls).toEqual([
    [workspace, id, "accept", "2"],
    [workspace, id, "decline", "2"],
  ]);
  expect(api.undoScheduleProposal).toHaveBeenCalledWith(workspace, id, "2");
});

it("settles Mail decisions, suggestions, lists, rules and preferences", async () => {
  const api = {
    updateManagedMailProfile: vi.fn(async () => ({})),
    updateManagedMailDecision: vi.fn(async () => ({})),
    adoptManagedMailSuggestion: vi.fn(async () => ({})),
    removeManagedMailPreference: vi.fn(async () => ({})),
    markManagedMailListRead: vi.fn(async () => ({})),
    deleteManagedMailList: vi.fn(async () => undefined),
    declineMailRule: vi.fn(async () => ({})),
  };
  const call = await connect(api);
  await call("update_mail_preferences", { goal: "An empty inbox by Friday" });
  expect(api.updateManagedMailProfile).toHaveBeenCalledWith({ goal: "An empty inbox by Friday" });
  const decision = { threadId: id, expectedVersion: 2 };
  await call("answer_mail_decision", { ...decision, action: "snooze", days: 3 });
  await call("answer_mail_decision", { ...decision, action: "snooze" });
  await call("answer_mail_decision", { ...decision, action: "dismiss", days: 3 });
  expect(api.updateManagedMailDecision.mock.calls).toEqual([
    [id, { action: "snooze", expectedVersion: 2, days: 3 }],
    [id, { action: "snooze", expectedVersion: 2 }],
    [id, { action: "dismiss", expectedVersion: 2 }],
  ]);
  await call("answer_mail_suggestion", { id: "s", answer: "accept" });
  await call("answer_mail_suggestion", { id: "s", answer: "remove" });
  expect(api.adoptManagedMailSuggestion).toHaveBeenCalledWith("s");
  expect(api.removeManagedMailPreference).toHaveBeenCalledWith("s");
  await call("mark_mail_list_read", { id });
  expect(api.markManagedMailListRead).toHaveBeenCalledWith(id, true);
  expect(await call("delete_managed_mail_list", { id })).toEqual({ deleted: true });
  await call("decline_mail_rule", { id, expectedVersion: 1 });
  expect(api.declineMailRule).toHaveBeenCalledWith(id, 1);
});

it("hides the person's own settings and answers from nohmi's scheduled agents", () => {
  const catalog: [string, PersonalOsToolDefinition][] = Object.entries(personalOsToolCatalog);
  const directed = catalog.filter(([, tool]) => tool.directed).map(([name]) => name);
  expect(directed).toContain("answer_schedule_suggestion");
  for (const scopes of [tasksHostScopes, calendarHostScopes, coordinatorHostScopes]) {
    const offered: string[] = availableToolNames(new Set<AccessScope>(scopes), false);
    expect(offered.filter((name) => directed.includes(name))).toEqual([]);
  }
  expect(availableToolNames(new Set<AccessScope>(["tasks:read", "tasks:write"]), false)).toEqual(
    expect.arrayContaining(["list_schedule_suggestions", "answer_schedule_suggestion"]),
  );
});
