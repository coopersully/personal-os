import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  scheduleProposalSchema,
  specialistPromptSchema,
  specialistResultSchema,
  specialistWorkspaceSchema,
  todayPublicationSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { result } from "../tool-result.js";

/** Auditing and daily-context MCP adapters. Execution behavior remains in the API. */
export function registerActivityTools(server: McpServer, api: PersonalOsApiClient): void {
  server.registerTool(
    "propose_schedule_decision",
    {
      title: "Propose a schedule change",
      description:
        "Offer a native task start time or move one local calendar event. The owner must answer before the schedule changes. A task time must be ahead and free on every one of the owner's calendars for the task's estimate (30 minutes without one); a busy time is refused. At most 7 Tasks proposals wait at once, and those in the next seven days may use at most half of that week's free waking time. An accepted task time is also held on the owner's local nohmi tasks calendar. Read the source revision first and reuse the same proposal ID on retry.",
      inputSchema: scheduleProposalSchema,
    },
    async (input) => result(await api.createScheduleProposal(input)),
  );
  const thread = z.object({ workspace: specialistWorkspaceSchema });
  server.registerTool(
    "list_specialist_requests",
    {
      title: "Read specialist thread",
      description:
        "Read recent manager requests and specialist replies in an authorized workspace.",
      inputSchema: thread,
    },
    async ({ workspace }) => result(await api.listSpecialistRequests(workspace)),
  );
  server.registerTool(
    "ask_workspace_specialist",
    {
      title: "Ask workspace specialist",
      description:
        "Queue an attributed request for the selected workspace. Reuse the same request ID on retry. The specialist keeps its existing permissions.",
      inputSchema: thread.extend(specialistPromptSchema.shape),
    },
    async ({ workspace, id, prompt }) => result(await api.askSpecialist(workspace, id, prompt)),
  );
  server.registerTool(
    "claim_specialist_request",
    {
      title: "Claim specialist request",
      description: "Claim a queued specialist request for five minutes before processing it.",
      inputSchema: thread.extend({ id: z.uuid() }),
    },
    async ({ workspace, id }) => result(await api.claimSpecialistRequest(workspace, id)),
  );
  server.registerTool(
    "answer_specialist_request",
    {
      title: "Answer specialist request",
      description:
        "Record a result for the current claim. Report actual domain receipts for any changes.",
      inputSchema: thread.extend({ id: z.uuid(), ...specialistResultSchema.shape }),
    },
    async ({ workspace, id, lease, answer }) =>
      result(await api.answerSpecialistRequest(workspace, id, lease, answer)),
  );
  server.registerTool(
    "get_weekly_check_in",
    {
      title: "Read weekly check-in",
      description:
        "Review the previous complete Sunday through Saturday in the planning timezone, or read a saved week. Unavailable domains return null.",
      inputSchema: z.object({ periodStart: z.iso.date().optional() }),
    },
    async ({ periodStart }) => result(await api.getWeeklyReview(periodStart)),
  );
  server.registerTool(
    "save_weekly_check_in",
    {
      title: "Save weekly check-in",
      description:
        "Save this week's dated check-in once. Goals are measured as of the observation date.",
      inputSchema: z.object({}),
    },
    async () => result(await api.saveWeeklyReview()),
  );
  server.registerTool(
    "get_today_dashboard",
    {
      description:
        "Read the current planning date, revision, pinned slots, daily layout and manager summaries.",
      inputSchema: z.object({}),
      title: "Read Today dashboard",
    },
    async () => result(await api.getTodayDashboard()),
  );
  server.registerTool(
    "get_today_glance",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the shared Today glance: the verdict, up to five rows that need the person, up to three checklist items, the next event, the money line, the handled count and each source's coverage and last-checked time. A stale, failed or unconnected source is never counted as clear; sources this grant cannot read report no_access.",
      inputSchema: z.object({}),
      title: "Read Today glance",
    },
    async () => result(await api.getTodayGlance()),
  );
  server.registerTool(
    "publish_today_dashboard",
    {
      description:
        "Publish the morning card order or refresh existing cards. Read the current dashboard revision first. Only plans_changed can rearrange an existing day.",
      inputSchema: todayPublicationSchema,
      title: "Publish Today dashboard",
    },
    async (input) => result(await api.publishTodayDashboard(input)),
  );
  server.registerTool(
    "list_activity",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description: "List recent audited actions by people, agents, and connectors.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(50) }),
      title: "List recent activity",
    },
    async (input) => result(await api.listActivity(input.limit)),
  );

  server.registerTool(
    "get_daily_brief",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Get a time-aware daily brief: events happening now, the next event, later-today commitments, overdue reminders, and tomorrow's outlook.",
      inputSchema: z.object({}),
      title: "Get daily brief",
    },
    async () => result(await api.getDailyBrief()),
  );
}
