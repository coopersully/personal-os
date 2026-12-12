import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  registerTasksHostSchema,
  reportTasksCheckSchema,
  type TaskSuggestionInput,
  taskWorkspaceQuerySchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/** Tasks adapter. The API owns planning time, filtering, sorting and authorization. */
export function registerTaskWorkspaceTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "list_task_workspace",
    {
      title: "List task workspace",
      description:
        "Read a globally filtered, sorted and grouped page of nohmi Tasks and Reminders, preserving each canonical kind and revision. Mixed discovery requires tasks:read and reminders:read. Omitted status means open in All/Today/Upcoming. History contains completed or cancelled items in active containers, excluding archived contents; Trash is recoverable deletion. due=today includes dated deadlines before the end of the planning day, including overdue, and excludes undated items. sort=auto ranks open deadlines in the next ten minutes first within each display group, then priority, deadline and stable identity; its observation time stays fixed across pagination. Today uses the person's planning timezone, includes overdue due dates and quietly rolls in open items scheduled on earlier days. Upcoming begins after today. Exact date bounds are inclusive. groupKey is a planning-local YYYY-MM-DD, a List/Project ID, or none. readOnly marks unavailable containers outside Trash; Trash permits guarded restoration including Inbox fallback. Pass nextCursor with the same filters to continue; total counts all matching records. Due times do not promise notification delivery. Existing kind-specific tools retain least-privilege access.",
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      inputSchema: taskWorkspaceQuerySchema,
    },
    async (query) => apiResult(() => api.listTaskWorkspace(query)),
  );
  server.registerTool(
    "get_tasks_host_setup",
    {
      title: "Read Tasks upkeep setup",
      description:
        "Read the install instructions for Tasks upkeep and the calling connection's registered Tasks hosts.",
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
    },
    async () => apiResult(() => api.getTasksHostSetup()),
  );
  server.registerTool(
    "register_tasks_host",
    {
      title: "Register Tasks upkeep host",
      description:
        "Register the calling connection's actual external automation ID and existing cadence as the owner's Tasks agent. Returns the server-issued bootstrap. Registration grants no authority to change Tasks: schedule suggestions go through propose_schedule_decision and change nothing until the owner accepts.",
      inputSchema: registerTasksHostSchema,
    },
    async (input) => apiResult(() => api.registerTasksHost(input)),
  );
  server.registerTool(
    "report_tasks_check",
    {
      title: "Report a completed Tasks check",
      description:
        "Report a successful check on the original active Tasks connection. Use its schedule ID and version, current completion time and, for Codex, actual next invocation. Retry with identical values.",
      inputSchema: reportTasksCheckSchema,
    },
    async (input) => apiResult(() => api.reportTasksCheck(input)),
  );
  server.registerTool(
    "propose_task_suggestion",
    {
      title: "Propose a Tasks yes/no card",
      description:
        "Offer one yes/no Tasks card; nothing changes until the owner answers. kind=create offers a task you found in a Mail message and also needs mail:read: pass sourceMessageId, title and optional notes and dueAt. A yes creates it in Inbox; each Mail message can be proposed once. kind=stale asks whether an open task still matters: pass taskId and its current revision as expectedSourceRevision. A no moves it to the Someday list, never Trash, and a task is not asked about again for 30 days. How many cards may wait at once follows Mail's single interrupt setting (quiet 1, balanced 3, proactive 6); a full queue is a conflict, so wait for answers. Reuse the same ID on retry.",
      inputSchema: z
        .object({
          kind: z.enum(["create", "stale"]),
          id: z.uuid(),
          reason: z.string().trim().min(1).max(400),
          sourceMessageId: z.uuid().optional(),
          title: z.string().trim().min(1).max(240).optional(),
          notes: z.string().trim().max(2000).nullable().optional(),
          dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
          taskId: z.uuid().optional(),
          expectedSourceRevision: z.string().optional(),
        })
        .strict(),
    },
    // The API validates the shape for each kind and owns every guard.
    async (input) => apiResult(() => api.createTaskSuggestion(input as TaskSuggestionInput)),
  );
}
