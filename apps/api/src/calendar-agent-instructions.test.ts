import { calendarHostScopes } from "@personal-os/domain";
import {
  calendarAgentBootstrap,
  calendarAgentInstallInstructions,
  calendarAgentSteps,
  calendarAgentWorkflow,
} from "./calendar-agent-instructions.js";
import { calendarAgentHostConfig } from "./calendar-agent-service.js";

describe("Calendar agent pack", () => {
  it("identifies its schedule by the Calendar agent’s own permissions", () => {
    expect(calendarAgentHostConfig).toMatchObject({
      key: "calendar",
      workspace: "calendar",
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

  it("defers weekly publication to the coordinator without inventing slots", () => {
    const week = calendarAgentSteps.find((step) => step.id === "week")?.text;
    expect(calendarAgentHostConfig.instructionVersion).toBe(6);
    expect(week).toContain("coordinator alone");
    expect(week).toContain("weekOf set to the next Monday");
    expect(week).toContain("week was skipped");
    expect(week).toContain("Never guess a missing duration");
    expect(week).toContain("allowed windows and protect meals and buffers");
    expect(week).toContain(
      "For Sunday planning only, do not create events, publish a plan or prompt",
    );
    expect(week).not.toMatch(/or an hour|run report|Calendar channel/);
  });

  it("preserves accepted Mail additions and clash questions in the full workflow", () => {
    expect(calendarAgentWorkflow).toContain("an explicit acceptance");
    expect(calendarAgentWorkflow).toContain("Then call add_calendar_event_from_mail");
    expect(calendarAgentWorkflow).toContain("For each clash call surface_calendar_conflict once");
    expect(calendarAgentWorkflow).toContain("Otherwise ask without a move.");
    expect(calendarAgentWorkflow).toContain("the week was skipped, skip the Sunday plan.");
    expect(calendarAgentWorkflow).toContain(
      "For Sunday planning only, do not create events, publish a plan or prompt",
    );
    expect(calendarAgentWorkflow).not.toMatch(
      /\. Do not create events|the week was skipped, do nothing/,
    );
  });

  it("raises clashes in pairs so a regrouped clash is not asked again", () => {
    const conflicts = calendarAgentSteps.find((step) => step.id === "conflicts")?.text;
    expect(conflicts).toContain("exactly the two items that clash");
    expect(conflicts).toContain("raise each clashing pair separately");
  });

  it("leaves out the person's own routines but keeps real repeating commitments", () => {
    const conflicts = calendarAgentSteps.find((step) => step.id === "conflicts")?.text;
    expect(conflicts).toContain("a check-in, a daily log or planning the day");
    expect(conflicts).toContain("never raise a clash that includes one");
    expect(conflicts).toContain(
      "with other people, a place, a call or a booking is a real commitment",
    );
    expect(conflicts).toContain("when you can’t tell, treat it as one");
    expect(conflicts).not.toContain("list_reminders");
  });

  it("binds every load to the registered schedule", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(calendarAgentBootstrap(id, 3)).toContain(
      `load_workspace_instructions with workspace calendar, scheduleId ${id} and expectedVersion 3`,
    );
    expect(calendarAgentInstallInstructions).toContain("Turn on my nohmi Calendar agent");
    expect(calendarAgentInstallInstructions).toContain("get_agent_setup");
    expect(calendarAgentHostConfig.instructions({ scheduleId: id, expectedVersion: 3 })).toContain(
      JSON.stringify({ scheduleId: id, expectedVersion: 3 }),
    );
  });
});
