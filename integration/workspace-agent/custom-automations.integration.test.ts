import type { createApiClient } from "@personal-os/api-client";
import { accessTokens, auditEvents, customAutomationRuns } from "@personal-os/database";
import type {
  AccessScope,
  CreateCustomAutomationInput,
  CustomAutomationList,
  SavedCustomAutomation,
  StartCustomAutomationRunResult,
} from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";
import { connectHumanFinanceClient } from "./human-finance.js";

const claude = "claude_code_routine" as const;
const day = 24 * 60 * 60_000;
const ordinary: AccessScope[] = ["tasks:read", "tasks:write", "calendar:read", "mail:read"];
const fridays = {
  type: "scheduled",
  localTimes: ["17:00"],
  weekdays: [5],
  timeZone: "America/New_York",
} as const;
const journal = {
  request: "Look at what I finished this week, write a short journal entry and add it to Notion.",
  icon: "note",
  hostSurface: claude,
  trigger: { ...fridays, localTimes: [...fridays.localTimes], weekdays: [...fridays.weekdays] },
  access: { tasks: "read" },
} satisfies CreateCustomAutomationInput;
const steps = [
  { title: "See what you finished", text: "Read the tasks finished since the last run." },
  { title: "Write it down", text: "Add one page to Journal in Notion." },
];
type Started = Extract<StartCustomAutomationRunResult, { state: "on" }>;

describe("The person's own automations", () => {
  let f: WorkspaceFixture;
  let human: ReturnType<typeof createApiClient>;
  beforeEach(async () => {
    f = await createMcpWorkspaceFixture();
    human = await connectHumanFinanceClient(f);
  }, 120_000);
  afterEach(async () => {
    await f?.close();
  });
  async function connect(scopes = ordinary) {
    const agent = await f.connectAgent(scopes);
    const raw = (name: string, args: Record<string, unknown> = {}) =>
      agent.client.callTool({ name, arguments: args });
    async function call<T>(name: string, args: Record<string, unknown> = {}) {
      const result = await raw(name, args);
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: T }).result;
    }
    async function refuse(name: string, args: Record<string, unknown> = {}) {
      const result = await raw(name, args);
      expect(result.isError, JSON.stringify(result)).toBe(true);
      return JSON.stringify(result.content);
    }
    return { ...agent, call, refuse };
  }
  type Agent = Awaited<ReturnType<typeof connect>>;
  const asOf = async () => new Date((await human.listCustomAutomations()).asOf);
  const only = async () => (await human.listCustomAutomations()).automations[0]!;
  /** What the agent's app does with the request the person sent. */
  async function setUp(agent: Agent) {
    const { setups, automations } = await agent.call<CustomAutomationList>("list_automations");
    const plan = setups[0]!;
    const { version } = automations.find(({ id }) => id === plan.automationId)!;
    const saved = await agent.call<SavedCustomAutomation>("update_automation", {
      automationId: plan.automationId,
      expectedVersion: version,
      name: "Friday journal",
      steps,
    });
    await agent.call("finish_automation_setup", {
      automationId: plan.automationId,
      expectedVersion: saved.setup!.expectedVersion,
      hostSurface: claude,
      hostAutomationId: "task-1",
    });
    return plan.automationId;
  }
  const start = (agent: Agent, automationId: string) =>
    agent.call<Started>("start_automation_run", { automationId, hostSurface: claude });
  const finish = (agent: Agent, runId: string, outcome = "changed") =>
    agent.call("finish_automation_run", { runId, outcome, summary: "One page added to Notion." });

  it("goes from the person's words to a first run", async () => {
    const agent = await connect();
    const { automation, request, setup } = await human.createCustomAutomation(journal);
    expect(automation).toMatchObject({
      name: "Look at what I finished this week,…",
      state: "setup",
      access: { tasks: "read", calendar: "off", mail: "off", finances: "off" },
      nextRunAt: null,
    });
    expect(request).toContain("call list_automations");
    // Only the agent's app gets the prompt.
    expect(setup).toBeNull();
    expect((await human.listCustomAutomations()).setups).toEqual([]);

    const { setups, steps: how } = await agent.call<CustomAutomationList>("list_automations");
    expect(how.length).toBeGreaterThan(0);
    expect(setups).toEqual([
      expect.objectContaining({ cron: "0 17 * * 5", blocked: null, existingTaskId: null }),
    ]);
    expect(setups[0]!.prompt).toContain(automation.id);
    // It isn't on without steps, or before the app says the task exists.
    const early = { automationId: automation.id, expectedVersion: 1, hostSurface: claude };
    expect(await agent.refuse("finish_automation_setup", early)).toContain("steps");
    expect(await start(agent, automation.id)).toMatchObject({ state: "off" });
    await setUp(agent);
    expect(await only()).toMatchObject({
      name: "Friday journal",
      state: "on",
      waitingSince: null,
      connected: true,
      steps,
    });

    const run = await start(agent, automation.id);
    expect(Date.parse(run.startedAt) - Date.parse(run.since)).toBe(7 * day);
    expect(run.instructions).toContain("2. Write it down: Add one page to Journal in Notion.");
    expect(run.instructions).toContain("only read Tasks. Don't open Calendar, Mail, Finances.");
    expect(run.instructions).toContain("in America/New_York, so use that for days");
    expect(run.instructions).toContain("such as this week or last month, cover that whole period");
    expect(run.instructions).not.toContain("wasn't covered");
    expect(run.instructions).toContain("never send a message to anyone, never move money");
    await finish(agent, run.runId);
    await finish(agent, run.runId);
    await agent.refuse("finish_automation_run", {
      runId: run.runId,
      outcome: "failed",
      summary: "No.",
    });
    const done = await only();
    expect(done.lastRun).toMatchObject({
      outcome: "changed",
      summary: "One page added to Notion.",
    });
    expect(new Date(done.nextRunAt!).getUTCDay()).toBe(5);
    const actions = (await f.db.select().from(auditEvents)).map(({ action }) => action);
    expect(actions).toEqual(expect.arrayContaining(["automation.created", "automation.set_up"]));
  });

  it("covers a missed or failed run with the next one", async () => {
    const agent = await connect();
    await human.createCustomAutomation(journal);
    const id = await setUp(agent);
    const first = await start(agent, id);
    await finish(agent, first.runId, "failed");
    f.advanceTime(7 * day);
    const second = await start(agent, id);
    expect(second.since).toBe(first.since);
    await finish(agent, second.runId, "nothing");
    // It never ran for a week, and the run after that one stopped without a word.
    f.advanceTime(14 * day);
    await start(agent, id);
    const last = await start(agent, id);
    expect(Date.parse(last.since)).toBe(Date.parse(second.startedAt) - 2 * 60 * 60_000);
    f.advanceTime(90 * day);
    const late = await start(agent, id);
    expect(Date.parse(late.startedAt) - Date.parse(late.since)).toBe(21 * day);
    expect(late.instructions).toContain("the time between wasn't covered");
  });

  it("does nothing while paused, after it is deleted, or from a leftover task", async () => {
    const agent = await connect();
    const other = await connect();
    await human.createCustomAutomation(journal);
    const id = await setUp(agent);
    expect((await start(other, id)).instructions).toContain("leftover");
    const paused = await human.updateCustomAutomation(id, {
      expectedVersion: (await only()).version,
      paused: true,
    });
    // Pausing is nohmi's own switch, so there is nothing to send to the app.
    expect(paused).toMatchObject({
      request: null,
      automation: { state: "paused", nextRunAt: null },
    });
    expect((await start(agent, id)).instructions).toContain("paused");
    await human.updateCustomAutomation(id, {
      expectedVersion: paused.automation.version,
      paused: false,
    });
    const run = await start(agent, id);
    expect(run.state).toBe("on");
    await other.refuse("finish_automation_run", {
      runId: run.runId,
      outcome: "nothing",
      summary: "Not mine.",
    });
    // Reconnecting nohmi moves it to the new connection by itself.
    await f.db
      .update(accessTokens)
      .set({ revokedAt: new Date(run.startedAt) })
      .where(eq(accessTokens.id, agent.credential.id));
    expect(await only()).toMatchObject({ connected: false });
    expect((await start(other, id)).state).toBe("on");
    expect(await only()).toMatchObject({ connected: true });
    await human.removeCustomAutomation(id);
    await human.removeCustomAutomation(id);
    expect((await start(other, id)).instructions).toContain("deleted");
    expect(await f.db.select().from(customAutomationRuns)).toEqual([]);
  });

  it("moves to new times only once the app has moved it", async () => {
    const agent = await connect();
    await human.createCustomAutomation(journal);
    const id = await setUp(agent);
    const { version } = await only();
    const moved = await human.updateCustomAutomation(id, {
      expectedVersion: version,
      trigger: {
        type: "scheduled",
        localTimes: ["09:00"],
        monthDay: 1,
        timeZone: fridays.timeZone,
      },
    });
    expect(moved.request).toMatch(/^Update my nohmi automation “Friday journal”/);
    expect(moved.automation).toMatchObject({ state: "on", nextRunAt: null });
    await expect(
      human.updateCustomAutomation(id, { expectedVersion: version, name: "Old" }),
    ).rejects.toMatchObject({ status: 409 });
    const [plan] = (await agent.call<CustomAutomationList>("list_automations")).setups;
    expect(plan).toMatchObject({ cron: "0 9 1 * *", existingTaskId: "task-1" });
    // The app read the old times, so its answer doesn't count for the new ones.
    const answer = { automationId: id, hostSurface: claude };
    await agent.refuse("finish_automation_setup", { ...answer, expectedVersion: version });
    await agent.call("finish_automation_setup", {
      ...answer,
      expectedVersion: plan!.expectedVersion,
    });
    const { nextRunAt } = await only();
    expect(nextRunAt).toMatch(/-01T1[34]:00/);
    // The old times again, sent whole, ask nothing of the app.
    const same = await only();
    expect(
      (
        await human.updateCustomAutomation(id, {
          expectedVersion: same.version,
          trigger: same.trigger,
        })
      ).request,
    ).toBeNull();
  });

  it("sets up again, moves to another app and says when a permission is missing", async () => {
    const agent = await connect();
    const limited = await connect(["calendar:read"]);
    await human.createCustomAutomation(journal);
    const id = await setUp(agent);
    const change = async (input: Record<string, unknown>) =>
      human.updateCustomAutomation(id, { expectedVersion: (await only()).version, ...input });
    // A few minutes early still counts for that Friday, so it isn't called late.
    f.advanceTime(Date.parse((await only()).nextRunAt!) - (await asOf()).getTime() - 5 * 60_000);
    const early = await start(agent, id);
    await finish(agent, early.runId);
    const { nextRunAt } = await only();
    expect(Date.parse(nextRunAt!) - Date.parse(early.startedAt)).toBeGreaterThan(6 * day);

    // Its scheduled task was deleted there. A new name here doesn't rename the task there.
    await change({ name: "Weekly journal" });
    const again = await change({ setUpAgain: true });
    expect(again.request).toContain("or create it if this app doesn’t have it");
    expect(again.automation).toMatchObject({ state: "on", taskName: "nohmi: Friday journal" });
    const [plan] = (await agent.call<CustomAutomationList>("list_automations")).setups;
    expect(plan).toMatchObject({
      surface: claude,
      taskName: "nohmi: Weekly journal",
      existingTaskName: "nohmi: Friday journal",
      trigger: journal.trigger,
    });
    const ready = { automationId: id, hostSurface: claude };
    await agent.call("finish_automation_setup", {
      ...ready,
      expectedVersion: plan!.expectedVersion,
    });
    expect(await only()).toMatchObject({ waitingSince: null, taskName: "nohmi: Weekly journal" });

    // New words: the next run rewrites the steps before it follows them.
    expect((await change({ request: "A haiku about my week." })).automation.stepsOutdated).toBe(
      true,
    );
    const rewrite = await start(agent, id);
    expect(rewrite.instructions).toContain("First call update_automation");
    await agent.call("update_automation", {
      automationId: id,
      expectedVersion: (await only()).version,
      steps: [{ title: "Write a haiku", text: "Three lines." }],
    });
    await finish(agent, rewrite.runId);
    expect(await only()).toMatchObject({ stepsOutdated: false });
    expect((await start(agent, id)).instructions).not.toContain("First call");

    // Allowed more than the connection has: it says so instead of only looking late.
    await change({ access: { tasks: "read", finances: "read" } });
    expect(await only()).toMatchObject({ connected: true, needs: ["finances"] });
    expect(await agent.refuse("start_automation_run", ready)).toContain("finances:read");
    await change({ access: { tasks: "read" } });

    // Until Codex has it, Claude keeps going. After that its old task is a leftover.
    await change({ hostSurface: "codex_desktop" });
    expect((await start(agent, id)).state).toBe("on");
    await agent.call("finish_automation_setup", {
      automationId: id,
      hostSurface: "codex_desktop",
      expectedVersion: (await only()).version,
    });
    expect((await start(agent, id)).instructions).toContain("runs in Codex now");

    // A connection that can't run it doesn't take it over, and doesn't see what it found.
    await f.db
      .update(accessTokens)
      .set({ revokedAt: await asOf() })
      .where(eq(accessTokens.id, agent.credential.id));
    await limited.refuse("start_automation_run", {
      automationId: id,
      hostSurface: "codex_desktop",
    });
    expect(await only()).toMatchObject({ connected: false });
    const { automations } = await limited.call<CustomAutomationList>("list_automations");
    expect(automations[0]!.lastRun).toMatchObject({ summary: null });
  });

  it("lets an agent make and change one, but not reach further than the person said", async () => {
    const agent = await connect();
    const made = await agent.call<SavedCustomAutomation>("create_automation", {
      ...journal,
      name: "Friday journal",
      steps,
    });
    expect(made).toMatchObject({ request: null, setup: { automationId: made.automation.id } });
    const change = {
      automationId: made.automation.id,
      expectedVersion: made.automation.version,
    };
    expect(
      await agent.refuse("update_automation", { ...change, access: { tasks: "write" } }),
    ).toContain("Only the person");
    await agent.call("update_automation", { ...change, access: { tasks: "off" } });
    // The person can, and a connection without that permission says what is missing.
    await human.updateCustomAutomation(made.automation.id, {
      expectedVersion: 2,
      access: { finances: "read" },
    });
    const [plan] = (await agent.call<CustomAutomationList>("list_automations")).setups;
    expect(plan!.blocked).toContain("finances:read");
    // Nor may it write steps that a connection with that permission would run.
    for (const [tool, args] of [
      ["update_automation", { ...change, expectedVersion: 3, steps }],
      ["remove_automation", { automationId: made.automation.id }],
    ] as const)
      expect(await agent.refuse(tool, args)).toContain("finances:read");
    await agent.refuse("finish_automation_setup", {
      ...change,
      expectedVersion: 3,
      hostSurface: claude,
    });
    await human.updateCustomAutomation(made.automation.id, {
      expectedVersion: 3,
      access: { tasks: "read" },
    });
    expect(await agent.call("remove_automation", { automationId: made.automation.id })).toEqual({
      automationId: made.automation.id,
      removed: true,
    });
    for (let i = 0; i < 30; i++) await human.createCustomAutomation(journal);
    await expect(human.createCustomAutomation(journal)).rejects.toMatchObject({ status: 409 });
  });
});
