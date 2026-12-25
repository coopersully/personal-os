import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  createCustomAutomationSchema,
  finishCustomAutomationRunSchema,
  finishCustomAutomationSetupSchema,
  idSchema,
  startCustomAutomationRunSchema,
  updateCustomAutomationSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const automation = z.object({ automationId: idSchema }).strict();

/** The person's own automations: made in nohmi or here, run on a schedule in this app. */
export function registerCustomAutomationTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "list_automations",
    {
      title: "List the person's own automations",
      description:
        "Start here when the person asks to set up, change or look at an automation of their own in nohmi. Returns every automation with its steps, schedule, what it may use and its last run. Anything waiting to be set up in this app also has a setup: the scheduled task's name, times and entire prompt, with the steps to follow. nohmi's own Mail, Tasks, Calendar and Coordinator agents are in get_agent_setup instead.",
      inputSchema: z.object({}).strict(),
    },
    async () => apiResult(() => api.listCustomAutomations()),
  );
  server.registerTool(
    "create_automation",
    {
      title: "Save a new automation of the person's own",
      description:
        "Saves something the person wants done on a schedule: their request in their words, one to twelve steps, its local times, and what it may use in nohmi (every workspace is off unless you say read or write; ask for no more than it needs). Use it for a scheduled task they already have too. Then follow the returned steps to create or update the scheduled task; nohmi doesn't run it by itself.",
      inputSchema: createCustomAutomationSchema,
    },
    async (input) => apiResult(() => api.createCustomAutomation(input)),
  );
  server.registerTool(
    "update_automation",
    {
      title: "Change an automation of the person's own",
      description:
        "Changes only the fields you pass: name, icon, request, all of its steps, times, app, or paused. Pass the version you read. New times or another app return what to change in the scheduled task; pass setUpAgain when that task is gone, and it returns how to make it again. You can narrow what it uses but not widen it; the person does that in nohmi.",
      inputSchema: updateCustomAutomationSchema.extend(automation.shape),
    },
    async ({ automationId, ...input }) =>
      apiResult(() => api.updateCustomAutomation(automationId, input)),
  );
  server.registerTool(
    "remove_automation",
    {
      title: "Delete an automation of the person's own",
      description:
        "Deletes the automation and its run history from nohmi. Only when the person asks; pausing keeps it. Delete its scheduled task in this app too, if you can.",
      inputSchema: automation,
    },
    async ({ automationId }) =>
      apiResult(async () => {
        await api.removeCustomAutomation(automationId);
        return { automationId, removed: true };
      }),
  );
  server.registerTool(
    "finish_automation_setup",
    {
      title: "Say an automation's scheduled task exists",
      description:
        "Turns the automation on, or confirms its new times. Call it only after this app has really created or updated the scheduled task. Repeating it is safe.",
      inputSchema: finishCustomAutomationSetupSchema.extend(automation.shape),
    },
    async ({ automationId, ...input }) =>
      apiResult(() => api.finishCustomAutomationSetup(automationId, input)),
  );
  server.registerTool(
    "start_automation_run",
    {
      title: "Start a run of the person's automation",
      description:
        "Call first in every run. Returns the current steps to follow, the runId and since: the moment to read from so nothing is missed. If state is off, follow the instructions and stop.",
      inputSchema: startCustomAutomationRunSchema.extend(automation.shape),
    },
    async ({ automationId, ...input }) =>
      apiResult(() => api.startCustomAutomationRun(automationId, input)),
  );
  server.registerTool(
    "finish_automation_run",
    {
      title: "Finish a run of the person's automation",
      description:
        "Call last in every run with the runId, its outcome (changed, nothing or failed) and one plain sentence for the person. Report failed when something couldn't be read or completed, so the next run covers it. The person sees the sentence on the automation's page; it sends no notification.",
      inputSchema: finishCustomAutomationRunSchema,
    },
    async (input) => apiResult(() => api.finishCustomAutomationRun(input)),
  );
}
