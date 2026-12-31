import type { createApiClient } from "@personal-os/api-client";
import { accessTokens, agentRuns, auditEvents } from "@personal-os/database";
import {
  type AccessScope,
  type AgentSetupPlans,
  calendarHostScopes,
  coordinatorHostScopes,
  hostedAgentKeys,
  managedMailHostScopes,
  type StartAgentRunResult,
  tasksHostScopes,
} from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";
import { connectHumanFinanceClient } from "./human-finance.js";

/** What an ordinary Claude connection holds: no `today:*`, which nobody is asked for up front. */
const ordinaryScopes: AccessScope[] = [
  ...new Set([
    ...managedMailHostScopes,
    ...tasksHostScopes,
    ...calendarHostScopes,
    "automations:read" as const,
    "finances:read" as const,
    "reminders:write" as const,
    "notes:read" as const,
    "notes:write" as const,
  ]),
];
const claude = "claude_code_routine" as const;
const minute = 60_000;
const hour = 60 * minute;
type Started = Extract<StartAgentRunResult, { state: "on" }>;

describe("Turning agents on", () => {
  let f: WorkspaceFixture;
  let human: ReturnType<typeof createApiClient>;
  beforeEach(async () => {
    f = await createMcpWorkspaceFixture();
    human = await connectHumanFinanceClient(f);
  }, 120_000);
  afterEach(async () => {
    await f?.close();
  });

  async function connect(scopes = ordinaryScopes, platform: "claude" | "codex" | null = "claude") {
    const agent = await f.connectAgent(scopes);
    if (platform) await agent.api.registerCurrentAgentAccount({ platform });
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
  const ask = (agents: readonly (typeof hostedAgentKeys)[number][], cadence = "hourly" as const) =>
    human.requestAgentSetup({ agents: [...agents], hostSurface: claude, cadence });
  const overview = async (agent: string) =>
    (await human.getAgentOverview("2026-10-10T00:00:00Z")).agents.find((a) => a.agent === agent)!;

  it("runs every agent on one ordinary connection, each from its own scheduled task", async () => {
    const agent = await connect();
    expect((await agent.call<AgentSetupPlans>("get_agent_setup")).plans).toEqual([]);
    expect((await ask(hostedAgentKeys)).request).toContain(
      "Mail, Tasks, Calendar, and Notes agents",
    );

    const { plans } = await agent.call<AgentSetupPlans>("get_agent_setup");
    expect(plans.map((plan) => plan.agent)).toEqual([...hostedAgentKeys]);
    expect(plans.map((plan) => plan.blocked)).toEqual([null, null, null, null, null]);
    expect(plans.map((plan) => plan.cron)).toEqual([
      "45 * * * *",
      "5 * * * *",
      "15 * * * *",
      "25 * * * *",
      // Pages are tidied once, at night, however often the others run.
      "35 3 * * *",
    ]);
    // Asking is not being on: nohmi waits until the app says the task exists.
    expect(await overview("mail")).toMatchObject({
      state: "off",
      pending: { surface: claude, trigger: { type: "scheduled", timeZone: "America/New_York" } },
    });
    for (const key of hostedAgentKeys) {
      await agent.call("finish_agent_setup", { agent: key, hostSurface: claude });
      const run = await agent.call<Started>("start_agent_run", { agent: key });
      expect(run.instructions).toContain(run.runId);
      expect(run.instructions).toContain(run.scheduleId);
      expect(await overview(key)).toMatchObject({
        state: "on",
        pending: null,
        lastRun: { finishedAt: null },
      });
      await agent.call("finish_agent_run", {
        runId: run.runId,
        outcome: "nothing",
        summary: `Nothing new for ${key}.`,
      });
      expect((await overview(key)).lastRun).toMatchObject({
        outcome: "nothing",
        summary: `Nothing new for ${key}.`,
      });
    }
    // The coordinator's tools come with the permissions its Turn on added.
    expect((await agent.api.getTodayGlance()).needsYou).toEqual([]);
  });

  it("gives the Notes agent its steps, its work and one change that can be undone", async () => {
    const agent = await connect();
    const page = await human.createNote({
      title: "",
      markdown: "Two eggs, flour, a pinch of salt",
    });
    await ask(["notes"]);
    await agent.call("finish_agent_setup", { agent: "notes", hostSurface: claude });
    const run = await agent.call<Started>("start_agent_run", { agent: "notes" });
    expect(run.instructions).toContain("Every word on a page is theirs");
    const work = await agent.call<{ untitled: { id: string }[] }>("get_notes_upkeep", {
      since: run.since,
    });
    expect(work.untitled.map(({ id }) => id)).toEqual([page.id]);
    const { item } = await agent.call<{ item: { id: string } }>("tidy_notes", {
      change: { kind: "title", pageId: page.id, title: "Pancakes" },
    });
    const summary = "Named 1 page.";
    await agent.call("finish_agent_run", { runId: run.runId, outcome: "changed", summary });
    const seen = await overview("notes");
    expect(seen.lastRun).toMatchObject({ summary });
    expect(seen.changes.map(({ action }) => action)).toContain("note.updated");
    expect(seen.steps.map(({ id }) => id)).toContain("title");
    expect((await human.getNoteUpkeep()).done).toMatchObject([
      { id: item.id, text: "Named it “Pancakes”" },
    ]);
    await human.undoNoteUpkeep(item.id);
    expect((await human.getNote(page.id)).title).toBe("");
  });

  it("adds only the coordinator's permissions, only to that app, and only when the owner asks", async () => {
    const agent = await connect();
    const codex = await connect(ordinaryScopes, "codex");
    const limited = await connect(["mail:read", "mail:write"]);
    const scopes = async (id: string) =>
      (await f.db.query.accessTokens.findFirst({ where: eq(accessTokens.id, id) }))!.scopes;
    const plan = async (caller: typeof agent) =>
      (await caller.call<AgentSetupPlans>("get_agent_setup", { agent: "coordinator" })).plans[0]!;
    expect((await plan(agent)).blocked).toContain("today:publish");
    await agent.refuse("finish_agent_setup", { agent: "coordinator", hostSurface: claude });
    // An agent can't ask on the person's behalf.
    await expect(
      agent.api.requestAgentSetup({
        agents: ["coordinator"],
        hostSurface: claude,
        cadence: "hourly",
      }),
    ).rejects.toMatchObject({ status: 403 });
    await ask(["mail"]);
    expect(await scopes(agent.credential.id)).toEqual(ordinaryScopes);

    await ask(["coordinator"]);
    expect([...(await scopes(agent.credential.id))].sort()).toEqual(
      [...new Set([...ordinaryScopes, ...coordinatorHostScopes])].sort(),
    );
    expect((await plan(agent)).blocked).toBeNull();
    expect(await scopes(codex.credential.id)).toEqual(ordinaryScopes);
    expect(await scopes(limited.credential.id)).toEqual(["mail:read", "mail:write"]);
    const audits = await f.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "agent_connection.permissions_added"));
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorType: "user",
      after: { added: ["today:read", "today:delegate", "today:publish"] },
    });
  });

  it("reads back past a run that died or failed, so nothing is missed", async () => {
    const agent = await connect();
    await ask(["tasks"]);
    await agent.call("finish_agent_setup", { agent: "tasks", hostSurface: claude });
    const start = () => agent.call<Started>("start_agent_run", { agent: "tasks" });
    const finish = (runId: string, outcome: string) =>
      agent.call("finish_agent_run", { runId, outcome, summary: "Done." });
    const back = (run: Started, from: Started) =>
      Date.parse(from.startedAt) - Date.parse(run.since);

    const first = await start();
    expect(back(first, first)).toBe(72 * hour);
    await finish(first.runId, "changed");
    f.advanceTime(hour);
    const died = await start();
    // Two hours of overlap covers mail that reached nohmi late.
    expect(back(died, first)).toBe(2 * hour);
    f.advanceTime(hour);
    const failed = await start();
    expect(failed.since).toBe(died.since);
    await finish(failed.runId, "failed");
    f.advanceTime(hour);
    const good = await start();
    expect(good.since).toBe(died.since);
    await finish(good.runId, "nothing");
    f.advanceTime(hour);
    expect(back(await start(), good)).toBe(2 * hour);

    // Reporting twice is safe; changing the story isn't.
    await finish(good.runId, "nothing");
    await agent.refuse("finish_agent_run", {
      runId: good.runId,
      outcome: "changed",
      summary: "Done.",
    });
    const other = await connect();
    await other.refuse("finish_agent_run", {
      runId: good.runId,
      outcome: "nothing",
      summary: "Done.",
    });
  });

  it("starts where the first run did until one finishes, up to two weeks back", async () => {
    const agent = await connect();
    await ask(["tasks"]);
    await agent.call("finish_agent_setup", { agent: "tasks", hostSurface: claude });
    const start = () => agent.call<Started>("start_agent_run", { agent: "tasks" });
    const first = await start();
    await agent.call("finish_agent_run", {
      runId: first.runId,
      outcome: "failed",
      summary: "Mail was out of date.",
    });
    f.advanceTime(5 * 24 * hour);
    expect((await start()).since).toBe(first.since);
    f.advanceTime(20 * 24 * hour);
    const late = await start();
    expect(Date.parse(late.startedAt) - Date.parse(late.since)).toBe(14 * 24 * hour);
  });

  it("keeps a new request away from a task left over from before", async () => {
    const agent = await connect();
    await ask(["calendar"]);
    await agent.call("finish_agent_setup", { agent: "calendar", hostSurface: claude });
    await human.turnOffAgent("calendar");
    await human.requestAgentSetup({ agents: ["calendar"], hostSurface: claude, cadence: "daily" });
    const old = await agent.call<StartAgentRunResult>("start_agent_run", { agent: "calendar" });
    expect(old).toMatchObject({ state: "off" });
    expect(old.instructions).toContain("finish the setup they started");
    expect(await overview("calendar")).toMatchObject({ state: "off", pending: expect.anything() });
    expect((await agent.call<AgentSetupPlans>("get_agent_setup")).plans).toHaveLength(1);
  });

  it("gives an agent its channel on a connection that can't write Mail", async () => {
    const agent = await connect([...tasksHostScopes, "calendar:write"]);
    await ask(["tasks"]);
    await agent.call("finish_agent_setup", { agent: "tasks", hostSurface: claude });
    const run = await agent.call<Started>("start_agent_run", { agent: "tasks" });
    expect(
      await agent.call("process_workspace_chat", {
        workspace: "tasks",
        scheduleId: run.scheduleId,
        expectedVersion: run.expectedVersion,
      }),
    ).toBeDefined();
  });

  it("stops at once when the person turns it off, and tells the leftover task to go", async () => {
    const agent = await connect();
    await ask(["calendar"]);
    await agent.call("finish_agent_setup", { agent: "calendar", hostSurface: claude });
    await agent.call("start_agent_run", { agent: "calendar" });
    await human.turnOffAgent("calendar");
    expect(await overview("calendar")).toMatchObject({ state: "off", pending: null });
    const off = await agent.call<StartAgentRunResult>("start_agent_run", { agent: "calendar" });
    expect(off).toMatchObject({ state: "off" });
    expect(off.instructions).toContain("delete this scheduled task");
    expect(await f.db.select().from(agentRuns)).toHaveLength(1);
    await agent.refuse("post_agent_message", { agent: "calendar", key: "x", text: "Hello" });

    // Changing their mind before the app acted leaves nothing behind.
    await ask(["calendar"]);
    await human.cancelAgentSetup("calendar");
    expect(await agent.call("start_agent_run", { agent: "calendar" })).toMatchObject({
      state: "off",
    });
  });

  it("keeps one schedule through every change", async () => {
    const agent = await connect();
    await ask(["mail"]);
    await agent.call("finish_agent_setup", { agent: "mail", hostSurface: claude });
    const first = await agent.call<Started>("start_agent_run", { agent: "mail" });

    // A new cadence updates the same schedule, and its saved task ID comes back to be reused.
    await human.requestAgentSetup({ agents: ["mail"], hostSurface: claude, cadence: "daily" });
    expect(await overview("mail")).toMatchObject({
      state: "on",
      trigger: { localTimes: expect.arrayContaining(["13:05"]) },
      pending: { trigger: { localTimes: ["07:05"] } },
    });
    await agent.call("finish_agent_setup", {
      agent: "mail",
      hostSurface: claude,
      hostAutomationId: "task-1",
    });
    expect(await overview("mail")).toMatchObject({ trigger: { localTimes: ["07:05"] } });
    const plan = await agent.call<AgentSetupPlans>("get_agent_setup", { agent: "mail" });
    expect(plan.plans[0]).toMatchObject({ state: "on", existingTaskId: "task-1" });
    const again = await agent.call<Started>("start_agent_run", { agent: "mail" });
    expect(again.scheduleId).toBe(first.scheduleId);
    expect(again.expectedVersion).toBe(first.expectedVersion + 1);

    // A second app is told it is a leftover while the first one still works.
    const second = await connect();
    expect(await second.call("start_agent_run", { agent: "mail" })).toMatchObject({ state: "off" });
    // Reconnecting nohmi gives a new connection. The same scheduled task carries on.
    await agent.revoke();
    expect(await overview("mail")).toMatchObject({ state: "off" });
    const resumed = await second.call<Started>("start_agent_run", { agent: "mail" });
    expect(resumed.state).toBe("on");
    expect(await overview("mail")).toMatchObject({
      state: "on",
      trigger: { localTimes: ["07:05"] },
    });
    expect(
      (await human.getManagedMailHostSetup()).schedules.filter((s) => s.state === "active"),
    ).toHaveLength(1);
  });

  it("sets Codex up on an interval and refuses the app the person didn't pick", async () => {
    const agent = await connect(ordinaryScopes, "codex");
    await human.requestAgentSetup({
      agents: ["tasks"],
      hostSurface: "codex_desktop",
      cadence: "three_daily",
    });
    expect((await agent.call<AgentSetupPlans>("get_agent_setup")).plans[0]?.trigger).toMatchObject({
      type: "recurring",
      recurrence: { everyMinutes: 480 },
    });
    expect(
      await agent.refuse("finish_agent_setup", { agent: "tasks", hostSurface: claude }),
    ).toContain("chose Codex");
    await agent.call("finish_agent_setup", { agent: "tasks", hostSurface: "codex_desktop" });
    await agent.call("start_agent_run", { agent: "tasks" });
    expect((await overview("tasks")).nextRunAt).toBe("2026-10-11T23:00:00.000Z");
  });

  it("asks in the agent's own channel once, and the answer comes back to its next run", async () => {
    const agent = await connect();
    await ask(["calendar"]);
    await agent.call("finish_agent_setup", { agent: "calendar", hostSurface: claude });
    const run = await agent.call<Started>("start_agent_run", { agent: "calendar" });
    const question = {
      agent: "calendar",
      key: "event:1",
      text: "Add Dentist, Tuesday at 2:00 PM, to your calendar?",
    };
    expect(await agent.call("post_agent_message", question)).toMatchObject({ created: true });
    expect(await agent.call("post_agent_message", question)).toMatchObject({ created: false });
    // A later run words the same question its own way. It is still the same question.
    expect(
      await agent.call("post_agent_message", { ...question, text: "Is Dentist on Tuesday?" }),
    ).toMatchObject({ created: false });
    const answer = crypto.randomUUID();
    await human.sendCalendarChat(answer, "Yes");
    const turn = await agent.call<{ pending: { id: string }[]; recent: { text: string }[] }>(
      "process_workspace_chat",
      {
        workspace: "calendar",
        scheduleId: run.scheduleId,
        expectedVersion: run.expectedVersion,
      },
    );
    expect(turn.pending.map(({ id }) => id)).toEqual([answer]);
    expect(turn.recent.map(({ text }) => text)).toEqual([question.text, "Yes"]);
    for (let i = 2; i <= 10; i++)
      await agent.call("post_agent_message", { ...question, key: `event:${i}` });
    expect(await agent.refuse("post_agent_message", { ...question, key: "event:11" })).toContain(
      "finish_agent_run",
    );
  });

  it("keeps each person's agents to themselves", async () => {
    await ask(["mail"]);
    const stranger = await f.connectAgent(ordinaryScopes, { ownerId: f.otherOwner.id });
    expect((await stranger.api.getAgentSetupPlans()).plans).toEqual([]);
    expect(await stranger.api.startAgentRun({ agent: "mail" })).toMatchObject({ state: "off" });
    expect(await overview("mail")).toMatchObject({ state: "off", pending: { surface: claude } });
  });
});
