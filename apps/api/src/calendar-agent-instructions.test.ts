import { calendarHostScopes } from "@personal-os/domain";
import {
  calendarAgentBootstrap,
  calendarAgentInstallInstructions,
  calendarAgentSteps,
  calendarAgentWorkflow,
} from "./calendar-agent-instructions.js";
import { calendarAgentHostConfig } from "./calendar-agent-service.js";

describe("Calendar agent pack", () => {
  it("registers on the exact Calendar grant as calendar", () => {
    expect(calendarAgentHostConfig).toMatchObject({
      key: "calendar",
      workspace: "calendar",
      exactGrant: true,
      label: "Calendar agent",
    });
    expect(calendarAgentHostConfig.scopes).toEqual(calendarHostScopes);
  });

  it("answers its channel first and keeps Cooper's ownership rules", () => {
    expect(calendarAgentSteps.map((step) => step.id)).toEqual([
      "chat",
      "ownership",
      "mail",
      "reach",
      "conflicts",
      "week",
      "report",
    ]);
    expect(calendarAgentWorkflow).toContain("process_workspace_chat with workspace calendar");
    expect(calendarAgentWorkflow).toContain("Never pick a time yourself");
    expect(calendarAgentWorkflow).toContain("every event you add has Undo");
    expect(calendarAgentWorkflow).toContain("Never send, accept, decline or answer an invitation");
    expect(calendarAgentWorkflow).toContain("surface_calendar_conflict once");
    expect(calendarAgentWorkflow).toContain(
      "Never create, change or close tasks, reminders or mail",
    );
    // The Sunday plan reads the Tasks agent's picks and never schedules tasks itself.
    expect(calendarAgentWorkflow).toContain("list_week_task_picks");
    expect(calendarAgentWorkflow).toContain("Never create, change or schedule tasks yourself");
    expect(calendarAgentWorkflow).not.toMatch(/\bNohmi\b/);
  });

  it("binds every load to the registered schedule", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(calendarAgentBootstrap(id, 3)).toContain(
      `load_workspace_instructions with workspace calendar, scheduleId ${id} and expectedVersion 3`,
    );
    expect(calendarAgentInstallInstructions).toContain("register_workspace_agent");
    expect(calendarAgentHostConfig.instructions({ scheduleId: id, expectedVersion: 3 })).toContain(
      JSON.stringify({ scheduleId: id, expectedVersion: 3 }),
    );
  });
});
