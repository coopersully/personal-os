import {
  type AccessScope,
  type AgentAccessArea,
  agentAccessArea,
  agentAccessAreas,
  isScheduledAgentScopeSet,
  isTextingRoutineScopeSet,
} from "@personal-os/domain";
import {
  availableToolNames,
  moreToolNames,
  type PersonalOsToolDefinition,
  type PersonalOsToolName,
  personalOsToolCatalog,
} from "./tool-catalog.js";

/**
 * What an agent reaches for on an ordinary day. Only these are listed up front, so an agent reads
 * a short menu; every other tool it may use is one search away. Keep this near sixty.
 */
const everydayTools = [
  "get_nohmi_context",
  "read_nohmi_guide",
  "register_agent_account",
  "get_today_glance",
  "get_daily_brief",
  "list_attention_items",
  "create_attention_item",
  "list_activity",
  "search_user_knowledge",
  "get_context_for_intent",
  "get_knowledge",
  "save_knowledge",
  "update_knowledge",
  "record_memory_use",
  "search_tasks",
  "list_tasks",
  "get_task",
  "create_task",
  "update_task",
  "complete_task",
  "trash_task",
  "list_task_lists",
  "list_task_projects",
  "list_goals",
  "update_goal",
  "search_notes",
  "list_reminders",
  "create_reminder",
  "update_reminder",
  "complete_reminder",
  "list_habits",
  "log_habit",
  "list_calendars",
  "list_events",
  "search_calendar",
  "preview_calendar_commitment",
  "create_event",
  "update_event",
  "delete_event",
  "get_mail_glance",
  "search_mail",
  "list_mail",
  "read_mail",
  "update_mail",
  "bulk_update_mail",
  "snooze_mail",
  "create_mail_draft",
  "update_mail_draft",
  "send_mail_draft",
  "list_mail_questions",
  "answer_mail_question",
  "get_finance_status",
  "get_finance_glance",
  "get_finance_needs_you",
  "get_finance_spending",
  "get_finance_budget_status",
  "list_finance_accounts",
  "list_finance_transactions",
  "search_finance",
  "update_finance_transaction",
  "answer_finance_question",
  "record_finance_stated_decisions",
  "read_text_conversation",
  "send_text_message",
  "list_x_bookmarks",
  "list_computers",
  "run_computer_action",
] as const satisfies readonly PersonalOsToolName[];

/**
 * Tools that instructions nohmi writes for its own agents name. They run while nobody is there to
 * allow a new tool, so they stay listed wherever such an agent can run.
 */
const agentTools = [
  "get_agent_setup",
  "finish_agent_setup",
  "start_agent_run",
  "finish_agent_run",
  "post_agent_message",
  "list_automations",
  "create_automation",
  "update_automation",
  "finish_automation_setup",
  "start_automation_run",
  "finish_automation_run",
  "load_workspace_instructions",
  "process_workspace_chat",
  "get_mail_status",
  "maintain_mail",
  "get_mail_maintenance_run",
  "publish_mail_inbox_status",
  "summarize_mail",
  "get_managed_mail_state",
  "get_managed_mail_decision",
  "put_managed_mail_decision",
  "add_managed_mail_list_message",
  "remove_managed_mail_list_message",
  "list_task_workspace",
  "suggest_task_from_mail",
  "close_out_task",
  "ask_about_stale_task",
  "plan_week_tasks",
  "list_week_task_picks",
  "list_tasks_agent_items",
  "undo_tasks_agent_item",
  "add_calendar_event_from_mail",
  "surface_calendar_conflict",
  "undo_calendar_agent_event",
] as const satisfies readonly PersonalOsToolName[];

/** Named by the coordinator's instructions, and listed once it can publish to Today. */
const coordinatorTools = [
  "list_specialist_requests",
  "ask_workspace_specialist",
  "get_week_plan",
  "prepare_week_plan",
  "get_today_dashboard",
  "publish_today_dashboard",
] as const satisfies readonly PersonalOsToolName[];

/** What Finance upkeep works with, listed for a connection allowed to run it. */
const financeUpkeepTools = [
  "maintain_finances",
  "explain_finance_upkeep_blocker",
  "get_finance_agent_steps",
  "load_finance_host_instructions",
  "acknowledge_finance_host_instructions",
  "observe_finance_host_schedule",
  "get_finance_continuations",
  "begin_finance_conversation_turn",
  "acknowledge_finance_conversation_turn",
  "reply_to_finance_conversation_turn",
  "get_finance_conversation_batch",
  "acknowledge_finance_conversation_batch",
  "reply_to_finance_conversation_batch",
  "exchange_finance_conversation_challenge",
  "get_finance_conversation_evidence",
  "get_finance_maintenance_execution_authorization",
  "refresh_finance_maintenance_execution_authorization",
  "get_finance_maintenance_run",
  "get_finance_ledger_challenge",
  "submit_finance_ledger_challenge",
  "read_finance_provider_transaction_evidence",
  "admit_finance_provider_source_facts",
  "publish_finance_chat_card",
  "create_finance_contextual_question",
  "get_finance_attention",
  "get_finance_months",
  "get_finance_payday",
  "get_finance_month_close",
  "record_finance_month_close",
  "get_finance_opening_position",
  "preview_finance_budget_start",
  "prepare_finance_evidence_refresh",
  "get_finance_evidence_refresh",
  "prepare_finance_budget_baseline_qualification",
  "get_finance_playbook",
  "get_financial_profile",
  "update_financial_profile",
  "get_finance_person_facts",
  "set_finance_person_facts",
  "create_finance_budget",
  "revise_finance_budget",
  "approve_finance_budget",
  "list_finance_goals",
  "manage_finance_goal",
  "get_finance_review_queue",
  "answer_finance_review",
  "undo_finance_review_answer",
  "propose_finance_categorizations",
  "apply_finance_categorizations",
  "get_finance_transaction",
  "link_finance_transactions",
  "request_finance_account_repair",
  "find_finance_leftover_accounts",
  "get_finance_account_duplicate_preview",
  "resolve_finance_account_duplicate",
  "disconnect_finance_account",
  "start_finance_account_connection",
  "sync_finance_accounts",
  "update_finance_account",
  "setup_finances",
] as const satisfies readonly PersonalOsToolName[];

/**
 * The tools a connection sees listed. One of nohmi's own scheduled agents already holds a small,
 * exact grant and keeps its whole list.
 */
export function listedToolNames(
  scopes: ReadonlySet<AccessScope>,
  readOnly: boolean,
  includeCompatibility = false,
): PersonalOsToolName[] {
  const available = availableToolNames(scopes, readOnly, includeCompatibility);
  const held = [...scopes];
  if (isScheduledAgentScopeSet(held) || isTextingRoutineScopeSet(held)) return available;
  const listed = new Set<PersonalOsToolName>([
    ...everydayTools,
    ...agentTools,
    ...(scopes.has("today:publish") ? coordinatorTools : []),
    ...(scopes.has("finances:maintain") ? financeUpkeepTools : []),
    // The reply routine for texts runs unattended too.
    ...(scopes.has("texting:execute")
      ? ([
          "claim_texting_agent_run",
          "checkpoint_texting_agent_run",
          "reply_to_texting_agent_run",
        ] as const)
      : []),
  ]);
  return [...available.filter((name) => listed.has(name)), ...moreToolNames];
}

export type FoundTool = {
  name: string;
  title?: string | undefined;
  description?: string | undefined;
  inputSchema: unknown;
};

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !skipped.has(word))
    // One form for "rules" and "rule", "categories" and "category".
    .map((word) => word.replace(/ies$/, "y").replace(/([^s])s$/, "$1"));
const skipped = new Set(["an", "and", "for", "from", "in", "my", "of", "on", "the", "to", "with"]);

const definitionOf = (name: string): PersonalOsToolDefinition | undefined =>
  personalOsToolCatalog[name as PersonalOsToolName];

/** Best matches first. A word in the tool's name counts for more than one in its description. */
export function searchTools(tools: readonly FoundTool[], query: string, limit = 8): FoundTool[] {
  const named = new Set(query.split(/[^a-z_]+/));
  const exact = tools.filter((tool) => named.has(tool.name));
  if (exact.length) return exact.slice(0, limit);
  const wanted = [...new Set(words(query))];
  return tools
    .map((tool) => {
      const name = new Set(words(`${tool.name} ${tool.title ?? ""}`));
      const about = new Set([
        ...words(tool.description ?? ""),
        definitionOf(tool.name)?.domain ?? "",
      ]);
      const score = wanted.reduce(
        (sum, word) => sum + (name.has(word) ? 3 : about.has(word) ? 1 : 0),
        0,
      );
      return { score, tool };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ tool }) => tool);
}

/** The parts of nohmi this connection holds nothing of. nohmi's own exact grants leave them out on purpose. */
export function turnedOffAreas(
  scopes: ReadonlySet<AccessScope>,
  withheld: readonly string[] = [],
): AgentAccessArea[] {
  const held = [...scopes];
  if (isScheduledAgentScopeSet(held) || isTextingRoutineScopeSet(held)) return [];
  const on = new Set(held.map(agentAccessArea));
  return agentAccessAreas.filter((area) => !on.has(area) && !withheld.includes(area));
}

/** The turned-off part a search was really about, when its tools fit better than any allowed one. */
export function turnedOffMatch(
  scopes: ReadonlySet<AccessScope>,
  query: string,
): AgentAccessArea | undefined {
  const off = new Set(turnedOffAreas(scopes));
  if (!off.size) return undefined;
  const entries = Object.entries(personalOsToolCatalog) as [string, PersonalOsToolDefinition][];
  const [best] = searchTools(
    entries
      .filter(([, tool]) => !tool.compatibility)
      .map(([name]) => ({ name, inputSchema: undefined })),
    query,
    1,
  );
  const needs = best && definitionOf(best.name)?.requiredScopes.map(agentAccessArea);
  return needs?.find((area) => off.has(area));
}

export const turnedOffHint =
  "This connection has no access here, though nohmi may have the data. Unless access.withheldWorkspaces names it, tell the person they can turn it on for this app on the Agents page (links.agentAccess). It works right away, with no new sign-in.";
