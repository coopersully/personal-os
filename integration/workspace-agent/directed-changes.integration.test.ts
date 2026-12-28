import { randomUUID } from "node:crypto";
import type { AccessScope } from "@personal-os/domain";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

// The whole app, so a guard on a path prefix cannot refuse what a route allows.
describe("changes an agent the person directs can make", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });
  const connect = async (scopes: AccessScope[]) => {
    const { client } = await f.connectAgent(scopes);
    return async <T>(name: string, args: Record<string, unknown> = {}) => {
      const response = await client.callTool({ name, arguments: args });
      expect(response.isError, `${name}: ${JSON.stringify(response)}`).not.toBe(true);
      return (response.structuredContent as { result: T }).result;
    };
  };

  it("saves reminder and Today settings", async () => {
    const call = await connect([
      "reminders:read",
      "reminders:write",
      "tasks:read",
      "today:read",
      "today:publish",
    ]);
    await call("update_reminder_settings", { newReminders: true });
    expect(await call("get_reminder_settings")).toMatchObject({
      defaultReminderActiveReminder: true,
    });
    await call("update_today_settings", {
      morningBriefing: { enabled: true, time: "07:30" },
      decisionAlerts: true,
      dayStartsAtHour: 6,
      weeklyReview: false,
    });
    expect(JSON.stringify(await call("get_today_settings"))).toContain("07:30");
  });

  it("sets up, logs and times a habit", async () => {
    const call = await connect(["tracking:read", "tracking:write", "tasks:read", "tasks:write"]);
    await call("save_habit", {
      name: "Walk",
      daysPerWeek: 3,
      kind: "duration",
      unit: "minutes",
      sessionMinutes: 20,
    });
    type Habit = { id: string; name: string; week: { start: string } };
    const { habits } = await call<{ habits: Habit[] }>("list_habits");
    const walk = habits.find((habit) => habit.name === "Walk");
    if (!walk) throw new Error("The habit was not saved.");
    const { id, week } = walk;
    await call("log_habit", { habitId: id, date: week.start, value: 10 });
    await call("run_habit_timer", { habitId: id, action: "start" });
    await call("run_habit_timer", { habitId: id, action: "discard" });
  });

  it("sets up a ritual", async () => {
    const call = await connect(["tracking:read", "tracking:write"]);
    await call("save_ritual", {
      title: "Wind down",
      time: "21:30",
      steps: [{ id: "teeth", label: "Brush teeth", kind: "checkbox" }],
    });
    expect(JSON.stringify(await call("list_rituals"))).toContain("Wind down");
  });

  it("picks an icon and color for a list", async () => {
    const call = await connect(["tasks:read", "tasks:write"]);
    const { id } = await call<{ id: string }>("create_task_list", {
      name: "Errands",
      idempotencyKey: randomUUID(),
    });
    await call("set_icon_and_color", { kind: "task_list", id, color: "#3b82f6" });
    expect(JSON.stringify(await call("list_icons_and_colors"))).toContain("#3b82f6");
  });

  it("changes Mail preferences and tidies an agent's list", async () => {
    const call = await connect(["mail:read", "mail:write", "tasks:read"]);
    await call("update_mail_preferences", { goal: "Answer people within a day" });
    const list = await call<{ id: string }>("create_managed_mail_list", {
      title: "Trips",
      description: "Bookings",
    });
    await call("mark_mail_list_read", { id: list.id });
    await call("delete_managed_mail_list", { id: list.id });
  });
});
