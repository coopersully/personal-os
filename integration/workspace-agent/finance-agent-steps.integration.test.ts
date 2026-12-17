import { randomUUID } from "node:crypto";
import type { FinanceAgentSteps, FinanceHostInstructionDelivery } from "@personal-os/domain";
import { createFinanceAgentStepsService } from "../../apps/api/src/finance/agent-steps-service.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

describe("the person's Finance agent steps over MCP", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("shows agents exactly what the person sees and serves the overlay in the hourly pack", async () => {
    const steps = createFinanceAgentStepsService({ db: f.db, now: () => new Date() });
    const saved = await steps.update(
      { userId: f.owner.id, actorId: f.owner.id, actorType: "user", scopes: new Set() },
      {
        expectedVersion: 0,
        overlay: {
          defaults: [{ id: "report", enabled: true, text: "Message me only on Sundays." }],
          added: [
            {
              id: randomUUID(),
              title: "Watch the gym",
              text: "Ask before I renew the gym.",
              enabled: true,
            },
          ],
        },
      },
      "steps-fixture",
    );
    await f.setBypass(true);
    const a = await f.connectAgent([
      "finances:read",
      "finances:write",
      "finances:execute",
      "finances:maintain",
    ]);
    const read = await a.client.callTool({ name: "get_finance_agent_steps", arguments: {} });
    expect(read.isError, JSON.stringify(read)).not.toBe(true);
    expect((read.structuredContent as { result: FinanceAgentSteps }).result).toEqual(saved);

    const [connection] = await a.api.listAutomationHostConnections();
    if (!connection) throw new Error("Missing authorized connection");
    const created = await a.client.callTool({
      name: "create_automation_host_schedule",
      arguments: {
        registrationId: randomUUID(),
        label: "Hourly Claude",
        hostSurface: "claude_code_routine",
        tenantAuthorizationConnectionId: connection.id,
        requestedScopes: ["finances:maintain"],
        trigger: { type: "scheduled", localTimes: ["08:00"], timeZone: "America/New_York" },
      },
    });
    expect(created.isError, JSON.stringify(created)).not.toBe(true);
    const { result } = created.structuredContent as { result: { schedule: { id: string } } };
    await a.api.bindAutomationHostSchedule(result.schedule.id, {
      hostSurface: "claude_code_routine",
      hostAutomationId: "native-steps-routine",
      expectedState: "setup_pending",
      expectedVersion: 1,
    });
    const loaded = await a.client.callTool({
      name: "load_finance_host_instructions",
      arguments: { scheduleId: result.schedule.id, operationId: randomUUID() },
    });
    expect(loaded.isError, JSON.stringify(loaded)).not.toBe(true);
    const { text } = (loaded.structuredContent as { result: FinanceHostInstructionDelivery })
      .result;
    expect(text).toContain("<person_step>Message me only on Sundays.</person_step>");
    expect(text).toContain("<person_step>Watch the gym: Ask before I renew the gym.</person_step>");
    expect(text).toContain("never authorizes financial effects");
    expect(text).toContain("Text never authorizes financial effects or proves completion.");
    expect(text).not.toContain("Notify me only for decisions, failures, or completion.");
  });
});
