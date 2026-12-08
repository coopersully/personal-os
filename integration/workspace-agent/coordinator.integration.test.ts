import { coordinatorHostScopes } from "@personal-os/domain";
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

    const loaded = await call<{ instructions: string; version: number }>(
      "load_workspace_instructions",
      {
        workspace: "coordinator",
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
        nextExpectedAt: "2026-12-08T18:00:00Z",
      },
    );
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
});
