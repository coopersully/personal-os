import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  prepareWeekPlanSchema,
  progressMeasureKeySchema,
  progressWorkspaceSchema,
  scheduleProposalSchema,
  skipWeekPlanSchema,
  specialistPromptSchema,
  specialistResultSchema,
  specialistWorkspaceSchema,
  todayPublicationSchema,
  weekPlanAutomaticSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult, result } from "../tool-result.js";

/** Auditing and daily-context MCP adapters. Execution behavior remains in the API. */
export function registerActivityTools(server: McpServer, api: PersonalOsApiClient): void {
  server.registerTool(
    "propose_schedule_decision",
    {
      title: "Propose a schedule change",
      description:
        "Offer a native task start time or move one local calendar event. The owner must answer before the schedule changes. Read the source revision first and reuse the same proposal ID on retry.",
      inputSchema: scheduleProposalSchema,
    },
    async (input) => apiResult(() => api.createScheduleProposal(input)),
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
    async ({ workspace }) => apiResult(() => api.listSpecialistRequests(workspace)),
  );
  server.registerTool(
    "ask_workspace_specialist",
    {
      title: "Ask workspace specialist",
      description:
        "Queue an attributed request for the selected workspace. Reuse the same request ID on retry. The specialist keeps its existing permissions.",
      inputSchema: thread.extend(specialistPromptSchema.shape),
    },
    async ({ workspace, id, prompt }) => apiResult(() => api.askSpecialist(workspace, id, prompt)),
  );
  server.registerTool(
    "claim_specialist_request",
    {
      title: "Claim specialist request",
      description: "Claim a queued specialist request for five minutes before processing it.",
      inputSchema: thread.extend({ id: z.uuid() }),
    },
    async ({ workspace, id }) => apiResult(() => api.claimSpecialistRequest(workspace, id)),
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
      apiResult(() => api.answerSpecialistRequest(workspace, id, lease, answer)),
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
    "get_workspace_progress",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      title: "Read how each workspace is going",
      description:
        "Read how Tasks, Mail, Calendar, Finances and Notes are going over the last twelve finished weeks (six months in Finances), compared only with the person’s own usual. Each workspace says behind, steady, better or unknown, its numbers by week, at most one suggestion, and in Tasks the habits, rituals and goals. behind names the one workspace worth raising. unknown and missing mean nohmi can’t tell, never that all is well. Measures with better null are never good or bad. Give workspace for one, or workspace, measure and period (a date from periods) for the records behind a number. For the records behind Finances use get_finance_months and the finance transaction tools. putOff true means the person said not now.",
      inputSchema: z
        .object({
          workspace: progressWorkspaceSchema.optional(),
          measure: progressMeasureKeySchema.optional(),
          period: z.iso.date().optional(),
        })
        .refine(
          ({ workspace, measure, period }) =>
            (!measure && !period) || (!!workspace && !!measure && !!period),
          "Give workspace, measure and period together to read records.",
        ),
    },
    async ({ workspace, measure, period }) =>
      apiResult(async () => {
        if (!workspace) return api.getProgress();
        return measure && period
          ? api.listProgressRecords(workspace, measure, period)
          : api.getWorkspaceProgress(workspace);
      }),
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
    "get_week_plan",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      title: "Read the week’s plan",
      description:
        "Read the plan for the week ahead, or this week until Thursday: the yes/no cards already asked with their answers, the times nohmi would suggest next, and every task left out with the reason. due is true when the registered coordinator should prepare it. pickedBy says whether the Tasks agent or nohmi’s fixed order chose the tasks. For needs_estimate, ask the person how long the task takes and save it with update_task; never guess.",
      inputSchema: z.object({ weekOf: z.iso.date().optional() }),
    },
    async ({ weekOf }) => result(await api.getWeekPlan(weekOf)),
  );
  server.registerTool(
    "prepare_week_plan",
    {
      annotations: { openWorldHint: false, destructiveHint: false },
      title: "Prepare the week’s plan",
      description:
        "Turn the current suggestions into yes/no cards on Today. Nothing is scheduled until the person says yes. Read get_week_plan first and pass its revision. picks optionally narrows and reorders the suggested tasks, most important first, each with a short plain reason; times are worked out again in that order. The registered coordinator must pass its scheduleId and can prepare a week only once, when it is due. Anyone else leaves scheduleId out and prepares only when the person asks.",
      inputSchema: prepareWeekPlanSchema,
    },
    async (input) => result(await api.prepareWeekPlan(input)),
  );
  server.registerTool(
    "skip_week_plan",
    {
      annotations: { openWorldHint: false, destructiveHint: false, idempotentHint: true },
      title: "Skip or resume a week’s plan",
      description:
        "Skip one week when the person asks: its unanswered cards are hidden and nothing is prepared. skipped false resumes it and brings back the cards that still fit. Not available to the coordinator’s hourly run.",
      inputSchema: skipWeekPlanSchema,
    },
    async (input) => result(await api.skipWeekPlan(input)),
  );
  server.registerTool(
    "set_week_plan_automatic",
    {
      annotations: { openWorldHint: false, destructiveHint: false, idempotentHint: true },
      title: "Turn Sunday planning on or off",
      description:
        "Choose whether the coordinator prepares the plan on Sundays, when the person asks. Planning by hand always works. Not available to the coordinator’s hourly run.",
      inputSchema: weekPlanAutomaticSchema,
    },
    async ({ automatic }) => result(await api.setWeekPlanAutomatic(automatic)),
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
        "Publish the morning card order or refresh existing cards. Read the current dashboard revision first. Only plans_changed can rearrange an existing day. A registered coordinator may supply ranking with its scheduleId and the current glance row ids and reasons in priority order, and day with one plain sentence about the day, the ids it rests on and when it stops being true.",
      inputSchema: todayPublicationSchema,
      title: "Publish Today dashboard",
    },
    async (input) => result(await api.publishTodayDashboard(input)),
  );
  server.registerTool(
    "list_activity",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List audited actions by people, agents, and connectors, newest first. Returns events and nextCursor; pass nextCursor as cursor to read older activity until it is null.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(50),
        cursor: z.string().min(1).max(512).optional(),
        actor: z
          .enum(["agent", "user"])
          .optional()
          .describe(
            "user lists what the person did themselves; agent lists what agents and connectors did for them. Leave out for both.",
          ),
        changes: z
          .boolean()
          .optional()
          .describe(
            "true lists only what changed, without routine syncs and check-ins. Keep the same actor and changes while paging.",
          ),
      }),
      title: "List activity",
    },
    async ({ changes, ...input }) =>
      apiResult(() => api.listActivityPage({ ...input, ...(changes ? { changes } : {}) })),
  );

  server.registerTool(
    "get_daily_brief",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Get a time-aware daily brief: events happening now, the next event, later-today commitments, overdue reminders, and tomorrow's outlook. `withheld` names the parts this connection may not read: their lists are empty for that reason, not because nothing is there, and free time is then unknown.",
      inputSchema: z.object({}),
      title: "Get daily brief",
    },
    async () => result(await api.getDailyBrief()),
  );
}
