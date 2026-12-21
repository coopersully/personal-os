import { tasksHostScopes } from "@personal-os/domain";
import {
  tasksAgentBootstrap,
  tasksAgentInstallInstructions,
  tasksAgentSteps,
  tasksAgentWorkflow,
} from "./tasks-agent-instructions.js";
import { tasksAgentHostConfig } from "./tasks-agent-service.js";

describe("Tasks agent pack", () => {
  it("registers on the exact Tasks grant as tasks", () => {
    expect(tasksAgentHostConfig).toMatchObject({
      key: "tasks",
      workspace: "tasks",
      exactGrant: true,
      label: "Tasks agent",
    });
    expect(tasksAgentHostConfig.scopes).toEqual(tasksHostScopes);
  });

  it("answers its channel first and keeps Cooper's ownership rules", () => {
    expect(tasksAgentSteps.map((step) => step.id)).toEqual([
      "chat",
      "ownership",
      "mail",
      "close",
      "stale",
      "week",
      "report",
    ]);
    expect(tasksAgentWorkflow).toContain("process_workspace_chat with workspace tasks");
    expect(tasksAgentWorkflow).toContain("Mail never creates tasks; you find them");
    expect(tasksAgentWorkflow).toContain("never delete a task");
    expect(tasksAgentWorkflow).toContain("Never answer your own cards");
    expect(tasksAgentWorkflow).toContain("suggest_task_from_mail once");
    expect(tasksAgentWorkflow).toContain("Never close on a guess");
    expect(tasksAgentWorkflow).toContain("A Calendar event ending does not prove completion");
    expect(tasksAgentWorkflow).toContain("In a shared Project it must also be assigned to them");
    expect(tasksAgentWorkflow).toContain("plan_week_tasks");
    expect(tasksAgentWorkflow).toContain("calendar owns");
    expect(tasksAgentWorkflow).not.toMatch(/\bNohmi\b/);
  });

  it("binds every load to the registered schedule", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    expect(tasksAgentBootstrap(id, 3)).toContain(
      `load_workspace_instructions with workspace tasks, scheduleId ${id} and expectedVersion 3`,
    );
    expect(tasksAgentInstallInstructions).toContain("register_workspace_agent");
    expect(tasksAgentInstallInstructions).toContain(
      "exactly Tasks read and write, Mail read, Calendar read and Reminders read",
    );
    const instructions = tasksAgentHostConfig.instructions({ scheduleId: id, expectedVersion: 3 });
    expect(instructions).toContain(JSON.stringify({ scheduleId: id, expectedVersion: 3 }));
    expect(instructions).toContain("close_out_task");
  });
});
