import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  answerTasksAgentItemSchema,
  askAboutStaleTaskSchema,
  closeOutTaskSchema,
  planWeekTasksSchema,
  suggestTaskFromMailSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/**
 * The Tasks agent's own writes, the cards and close-outs the app shows with Undo, and the Sunday
 * picks the Calendar agent reads. The list carries every waiting card, as the app does.
 */
export function registerTasksAgentTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "suggest_task_from_mail",
    {
      title: "Offer a to-do found in Mail",
      description:
        "Tasks agent only. Offer one to-do or deadline from the exact Mail message as a yes/no card; nothing is added until the person says yes. Pass the host from your instructions. Give a deadline only if the message gives one. Leave replies to write (Mail), agreed times (Calendar) and money (Finances) alone. One card per message; repeating the same call is safe.",
      inputSchema: suggestTaskFromMailSchema,
    },
    async (input) => apiResult(() => api.suggestTaskFromMail(input)),
  );
  server.registerTool(
    "close_out_task",
    {
      title: "Close out a task that evidence shows is done",
      description:
        "Tasks agent only. Complete one open task the person owns. Shared tasks must also be assigned to them. Pass the host, current task revision and direct evidence for that exact action dated after task creation (Mail confirmation or receipt, or a completed reminder). A Calendar event ending does not prove completion. Ask if unsure. Posts to the Tasks channel with Undo. Never deletes. Refuses a task with a recorded manual reopen or a prior reversed close-out. Repeating the same task and evidence is safe.",
      inputSchema: closeOutTaskSchema,
    },
    async (input) => apiResult(() => api.closeOutTask(input)),
  );
  server.registerTool(
    "ask_about_stale_task",
    {
      title: "Ask about a stale task",
      description:
        "Tasks agent only. Ask once per task revision, as a yes/no card and a Tasks channel post, whether to remove a stale task (cancel it) or move its due date. nohmi writes the question and names both answers on the buttons (Remove task or Keep task, Move to a date or Keep its date), so reason says only why you ask and never how to answer. Pass the task's current revision.",
      inputSchema: askAboutStaleTaskSchema,
    },
    async (input) => apiResult(() => api.askAboutStaleTask(input)),
  );
  server.registerTool(
    "plan_week_tasks",
    {
      title: "Pick this week's tasks (Sunday plan)",
      description:
        "Tasks agent only. Replace the picks for weekOf with up to 15 open tasks in priority order, each with a short reason. Include shared tasks only while the person has access and is the assignee. Reserved tasks and task revisions declined for that local week are ineligible. Returns the updated picks and revisions. This does not reserve time.",
      inputSchema: planWeekTasksSchema,
    },
    async (input) => apiResult(() => api.planWeekTasks(input)),
  );
  server.registerTool(
    "list_week_task_picks",
    {
      title: "Read this week's task picks",
      description:
        "Read eligible picks for weekOf or omit it for the latest week. Use the intended local Monday for planning. Shared tasks require active access and assignment to the person. Reserved tasks and revisions declined for that local week are excluded. Keep pickId, pickRevision, taskId, taskRevision and readinessRevision for revalidation. A null readinessRevision means unchecked prerequisites. A null estimateMinutes means unknown duration.",
      inputSchema: z.object({ weekOf: z.iso.date().optional() }),
    },
    async ({ weekOf }) => apiResult(() => api.getWeekTaskPicks(weekOf)),
  );
  server.registerTool(
    "list_tasks_agent_items",
    {
      title: "List the Tasks agent's cards and close-outs",
      description:
        "Read every waiting Tasks agent card (to-dos from Mail, stale-task questions) and the 50 most recent handled items, including tasks it closed on evidence and whether they were undone. The same list the app shows.",
      inputSchema: z.object({}),
    },
    async () => apiResult(() => api.listTasksAgentItems()),
  );
  server.registerTool(
    "answer_tasks_agent_item",
    {
      title: "Answer a Tasks agent card",
      description:
        "Answer one waiting Tasks agent card for the person, yes or no, naming the revision you read. Yes adds the task from Mail, drops (cancels) a stale task or moves its due date; no changes nothing. Only when the person has answered; the Tasks agent never answers its own cards. Returns stale if the card or its task changed.",
      inputSchema: answerTasksAgentItemSchema.extend({ id: z.uuid() }),
    },
    async ({ id, ...input }) => apiResult(() => api.answerTasksAgentItem(id, input)),
  );
  server.registerTool(
    "undo_tasks_agent_item",
    {
      title: "Undo a Tasks agent close-out or answer",
      description:
        "Reopen a task the Tasks agent closed (use when the person says it isn't done), or undo your own answer to a card within two minutes. Repeating it is safe.",
      inputSchema: z.object({ id: z.uuid() }),
    },
    async ({ id }) => apiResult(() => api.undoTasksAgentItem(id)),
  );
}
