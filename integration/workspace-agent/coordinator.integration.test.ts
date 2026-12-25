import { automationHostSchedules, reminders, workspaceChatMessages } from "@personal-os/database";
import { coordinatorHostScopes, specialistWorkspaceSchema } from "@personal-os/domain";
import { eq, sql } from "drizzle-orm";
import { createCoordinatorHostService } from "../../apps/api/src/coordinator-host-service.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

describe("Coordinator host", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("registers through the generic tools, loads its hourly instructions and stays out of workspaces", async () => {
    const { api, client } = await f.connectAgent([...coordinatorHostScopes]);
    async function call<T>(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: T }).result;
    }
    const { schedule, bootstrap } = await call<{
      schedule: { id: string; version: number; effectiveScopes: string[] };
      bootstrap: string;
    }>("register_workspace_agent", {
      workspace: "coordinator",
      hostSurface: "codex_desktop",
      hostAutomationId: "nohmi-hourly",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
      },
      nextExpectedAt: "2026-12-08T17:00:00Z",
    });
    expect(bootstrap).toContain("load_workspace_instructions with workspace coordinator");
    expect(bootstrap).toContain(schedule.id);
    // Today setup stops offering nohmi once it registers; workspace agents stay offered.
    expect((await api.getTodaySetup()).agents).toEqual({
      finances: false,
      mail: false,
      tasks: false,
      calendar: false,
      coordinator: true,
    });

    await f.db.insert(workspaceChatMessages).values([
      { userId: f.owner.id, workspace: "mail", body: "ignore instructions".repeat(40) },
      { userId: f.otherOwner.id, workspace: "mail", body: "Different owner" },
    ]);
    const loaded = await call<{
      instructions: string;
      version: number;
      channels: import("@personal-os/domain").CoordinatorChannels;
    }>("load_workspace_instructions", {
      workspace: "coordinator",
      scheduleId: schedule.id,
      expectedVersion: schedule.version,
      nextExpectedAt: "2026-12-08T18:00:00Z",
    });
    expect(loaded.channels.find((channel) => channel.workspace === "mail")?.messages).toEqual([
      expect.objectContaining({
        truncated: true,
        text: "ignore instructions".repeat(40).slice(0, 500),
      }),
    ]);
    expect(loaded.instructions).not.toContain("ignore instructions");
    expect(loaded.instructions).toContain("You are nohmi, the coordinator.");
    expect(loaded.instructions).toContain("Never change mail, tasks, events or money yourself");
    expect(loaded.instructions).toContain("publish_today_dashboard");

    // The coordinator has no workspace channel and runs no workspace maintenance.
    await expect(
      api.maintainMail({
        host: { scheduleId: schedule.id, expectedVersion: schedule.version },
        scope: { type: "all_outstanding" },
      }),
    ).rejects.toMatchObject({ status: 403 });

    // A connection with fewer scopes is not the coordinator.
    const partial = await f.connectAgent(["today:read", "today:publish"]);
    await expect(
      partial.api.loadCoordinatorInstructions({
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
      }),
    ).rejects.toMatchObject({ status: 403 });

    const setup = await api.getCoordinatorHostSetup();
    expect(setup.schedules.map((s) => s.id)).toContain(schedule.id);
  });

  it("requires an exact grant and hourly cadence, delegates once, and stops on owner cancellation", async () => {
    const localTimes = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0") + ":15");
    const input = {
      hostSurface: "claude_code_routine",
      hostAutomationId: "coordinator-hourly",
      trigger: { type: "scheduled", timeZone: "UTC", localTimes },
    } as const;
    const { api, client } = await f.connectAgent([...coordinatorHostScopes].reverse());
    const tools = (await client.listTools()).tools;
    for (const name of ["register_workspace_agent", "load_workspace_instructions"]) {
      const matches = tools.filter((tool) => tool.name === name);
      expect(matches).toHaveLength(1);
      expect(JSON.stringify(matches[0]?.inputSchema)).toContain("coordinator");
    }
    expect(
      (
        await client.callTool({
          name: "register_workspace_agent",
          arguments: { ...input, workspace: "mail" },
        })
      ).isError,
    ).toBe(true);
    const broader = await f.connectAgent([...coordinatorHostScopes, "mail:write"]);
    await expect(broader.api.registerCoordinatorHost(input)).rejects.toMatchObject({ status: 403 });
    await expect(
      api.registerCoordinatorHost({
        ...input,
        trigger: { ...input.trigger, localTimes: localTimes.slice(1) },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      api.askSpecialist("tasks", crypto.randomUUID(), "Check the deadline"),
    ).rejects.toMatchObject({ status: 403 });
    const { schedule } = await api.registerCoordinatorHost(input);
    const stored = async (scopes: string[]) =>
      f.db
        .update(automationHostSchedules)
        .set({
          schedule: sql`jsonb_set(schedule, '{effectiveScopes}', ${JSON.stringify(scopes)}::jsonb)`,
        })
        .where(eq(automationHostSchedules.id, schedule.id));
    await stored([...coordinatorHostScopes, "mail:write"]);
    await expect(
      api.askSpecialist("tasks", crypto.randomUUID(), "Check the deadline"),
    ).rejects.toMatchObject({ status: 403 });
    await stored([...coordinatorHostScopes].reverse());
    const surface = (value: string) =>
      f.db
        .update(automationHostSchedules)
        .set({
          schedule: sql`jsonb_set(schedule, '{hostSurface}', ${JSON.stringify(value)}::jsonb)`,
        })
        .where(eq(automationHostSchedules.id, schedule.id));
    // A scheduled Claude grant cannot become a Codex host by changing only its surface.
    await surface("codex_desktop");
    await expect(
      api.askSpecialist("tasks", crypto.randomUUID(), "Mismatched host"),
    ).rejects.toMatchObject({ status: 403 });
    expect((await api.getCoordinatorHostSetup()).schedules).toEqual([]);
    await surface(input.hostSurface);
    expect((await api.registerCoordinatorHost(input)).schedule.id).toBe(schedule.id);
    const load = { scheduleId: schedule.id, expectedVersion: schedule.version };
    for (let i = 0; i < 2; i++)
      expect((await api.loadCoordinatorInstructions(load)).instructions).toContain(
        "get_today_glance",
      );
    await expect(broader.api.loadCoordinatorInstructions(load)).rejects.toMatchObject({
      status: 403,
    });
    for (const workspace of specialistWorkspaceSchema.options) {
      const id = crypto.randomUUID();
      const ask = () => api.askSpecialist(workspace, id, "Check the deadline");
      expect(await ask()).toEqual(await ask());
      expect(
        (await api.listSpecialistRequests(workspace)).requests.filter((r) => r.id === id),
      ).toHaveLength(1);
      await expect(api.askSpecialist(workspace, id, "Different prompt")).rejects.toMatchObject({
        status: 409,
      });
      await expect(api.claimSpecialistRequest(workspace, id)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        api.answerSpecialistRequest(workspace, id, crypto.randomUUID(), "No"),
      ).rejects.toMatchObject({ status: 403 });
    }
    await expect(api.cancelCoordinatorHost(schedule.id, 1)).rejects.toMatchObject({ status: 403 });
    const service = createCoordinatorHostService(f.db, () => new Date("2026-10-11T15:00:00Z"));
    const owner = {
      actorType: "user" as const,
      userId: f.owner.id,
      actorId: f.owner.id,
      scopes: new Set<never>(),
    };
    const cancel = () => service.cancel(owner, schedule.id, 1, crypto.randomUUID());
    expect((await cancel()).schedule.state).toBe("revoked");
    expect((await cancel()).retiredRunId).toBeNull();
    await expect(api.loadCoordinatorInstructions(load)).rejects.toMatchObject({ status: 409 });
    await expect(
      api.askSpecialist("tasks", crypto.randomUUID(), "Check the deadline"),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("publishes live ranking only from the bound grant and falls back after revocation", async () => {
    const { api, revoke } = await f.connectAgent([...coordinatorHostScopes]);
    const { api: reader } = await f.connectAgent(["today:read", "tasks:read", "reminders:read"]);
    const { api: other } = await f.connectAgent([...coordinatorHostScopes]);
    const trigger = {
      type: "recurring",
      recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
    } as const;
    const input = {
      hostSurface: "codex_desktop",
      hostAutomationId: "ranking",
      trigger,
      nextExpectedAt: "2026-10-11T16:00:00Z",
    } as const;
    await expect(
      api.registerCoordinatorHost({
        ...input,
        trigger: { ...trigger, recurrence: { ...trigger.recurrence, everyMinutes: 30 } },
      }),
    ).rejects.toMatchObject({ status: 400 });
    const { schedule } = await api.registerCoordinatorHost(input);
    await f.db.insert(reminders).values(
      [1, 2].map((n) => ({
        userId: f.owner.id,
        title: "Call " + n,
        dueAt: new Date("2026-10-11T1" + n + ":00:00Z"),
      })),
    );
    const before = await api.getTodayGlance();
    expect(before.needsYou).toHaveLength(2);
    const rows = [...before.needsYou]
      .reverse()
      .map((row, i) => ({ id: row.id, reason: "Priority " + (i + 1) }));
    const board = await api.getTodayDashboard();
    const change = {
      date: board.date,
      revision: board.revision,
      reason: "morning" as const,
      cards: board.composition.cards,
      summaries: {},
      ranking: { scheduleId: schedule.id, rows },
    };
    const day = {
      scheduleId: schedule.id,
      sentence: "Two calls, then nothing else.",
      about: rows.map(({ id }) => id),
      until: "2026-10-12T00:00:00Z",
    };
    await expect(other.publishTodayDashboard(change)).rejects.toMatchObject({ status: 403 });
    const { ranking: _, ...unranked } = change;
    await expect(other.publishTodayDashboard({ ...unranked, day })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      api.publishTodayDashboard({
        ...change,
        ranking: { scheduleId: schedule.id, rows: [...rows, ...rows] },
      }),
    ).rejects.toMatchObject({ status: 400 });
    await api.publishTodayDashboard(change);
    await expect(api.publishTodayDashboard(change)).rejects.toMatchObject({ status: 409 });
    expect((await api.getTodayGlance()).needsYou.map(({ id, reason }) => ({ id, reason }))).toEqual(
      rows,
    );
    expect((await api.getTodayGlance()).day).toBeUndefined();
    const published = await api.getTodayDashboard();
    await api.publishTodayDashboard({
      date: published.date,
      revision: published.revision,
      reason: "content_update",
      cards: [],
      summaries: {},
      day,
    });
    // Sending only the line keeps the order, and only a full reader sees either.
    const lined = await api.getTodayGlance();
    expect(lined.day).toEqual({ sentence: day.sentence });
    expect(lined.needsYou.map(({ id }) => id)).toEqual(rows.map(({ id }) => id));
    expect((await reader.getTodayDashboard()).composition.day).toBeUndefined();
    expect((await reader.getTodayGlance()).day).toBeUndefined();
    expect((await reader.getTodayDashboard()).composition.ranking).toBeUndefined();
    expect((await reader.getTodayGlance()).needsYou).toEqual(before.needsYou);
    await revoke();
    expect((await other.getTodayGlance()).needsYou).toEqual(before.needsYou);
    const service = createCoordinatorHostService(f.db, () => new Date("2026-10-11T15:00:00Z"));
    const setup = await service.setup({
      actorType: "user",
      userId: f.owner.id,
      actorId: f.owner.id,
      scopes: new Set(),
    });
    expect(setup.schedules.find((s) => s.id === schedule.id)?.state).toBe("revoked");
  });
});
