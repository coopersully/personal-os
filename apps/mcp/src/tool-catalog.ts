import {
  type AccessScope,
  accessScopeSchema,
  calendarHostScopes,
  coordinatorHostScopes,
  type FinancePresentationKind,
  isCalendarHostScopeSet,
  isCoordinatorHostScopeSet,
  isScheduledAgentScopeSet,
  isTasksHostScopeSet,
  tasksHostScopes,
} from "@personal-os/domain";

export const personalOsToolStages = [
  "context",
  "inspect",
  "prepare",
  "commit",
  "verify",
  "recover",
] as const;
export type PersonalOsToolStage = (typeof personalOsToolStages)[number];

export const personalOsToolPolicies = [
  "read_only",
  "preview",
  "approve_each",
  "approved_rule",
] as const;
export type PersonalOsToolPolicy = (typeof personalOsToolPolicies)[number];

export type PersonalOsToolDefinition = {
  coordinatorVariant?: PersonalOsToolDefinition;
  /** Shown instead on the Calendar agent's exact grant. */
  calendarVariant?: PersonalOsToolDefinition;
  /** Shown instead on the Tasks agent's exact grant. */
  tasksVariant?: PersonalOsToolDefinition;
  /**
   * The Tasks or Calendar agent's own write. On that agent's exact grant every other write in its
   * workspace is hidden, and the API refuses it: the agent changes its workspace only through
   * its own cards and recorded changes with Undo.
   */
  workspaceAgentOwn?: boolean;
  compatibility?: boolean;
  destructive?: boolean;
  domain: string;
  idempotent?: boolean;
  openWorld?: boolean;
  policy: PersonalOsToolPolicy;
  presentation?: FinancePresentationKind;
  readOnly: boolean;
  requiredScopes: readonly AccessScope[];
  /** For an agent the person is directing. Hidden on a scheduled agent's exact grant. */
  directed?: boolean;
  scopeMatch?: "any" | "all";
  stage: PersonalOsToolStage;
};

const allScopes = accessScopeSchema.options;
const assistantDomains = ["mail", "calendar", "reminders", "tasks", "finances", "goals"];
const domainReadScopes = allScopes.filter(
  (scope) =>
    scope.endsWith(":read") && assistantDomains.includes(scope.slice(0, scope.indexOf(":"))),
);
const domainWriteScopes = allScopes.filter(
  (scope) =>
    scope.endsWith(":write") && assistantDomains.includes(scope.slice(0, scope.indexOf(":"))),
);

function read(
  domain: string,
  requiredScopes: readonly AccessScope[],
  stage: PersonalOsToolStage = "inspect",
  options: Pick<PersonalOsToolDefinition, "openWorld" | "presentation"> = {},
): PersonalOsToolDefinition {
  return {
    domain,
    scopeMatch: domain === "assistant" ? "any" : "all",
    policy: "read_only",
    readOnly: true,
    requiredScopes,
    stage,
    ...options,
  };
}

function preview(
  domain: string,
  requiredScopes: readonly AccessScope[],
  options: Pick<PersonalOsToolDefinition, "openWorld" | "presentation"> = {},
): PersonalOsToolDefinition {
  return {
    domain,
    scopeMatch: domain === "assistant" ? "any" : "all",
    idempotent: true,
    policy: "preview",
    readOnly: true,
    requiredScopes,
    stage: "prepare",
    ...options,
  };
}

function write(
  domain: string,
  requiredScopes: readonly AccessScope[],
  options: Partial<
    Pick<
      PersonalOsToolDefinition,
      "destructive" | "idempotent" | "openWorld" | "policy" | "presentation" | "stage"
    >
  > = {},
): PersonalOsToolDefinition {
  return {
    domain,
    scopeMatch: domain === "assistant" ? "any" : "all",
    policy: options.policy ?? "approve_each",
    readOnly: false,
    requiredScopes,
    stage: options.stage ?? "commit",
    ...(options.destructive === undefined ? {} : { destructive: options.destructive }),
    ...(options.idempotent === undefined ? {} : { idempotent: options.idempotent }),
    ...(options.openWorld === undefined ? {} : { openWorld: options.openWorld }),
    ...(options.presentation === undefined ? {} : { presentation: options.presentation }),
  };
}

/** A write the Tasks or Calendar agent makes through its own route on its exact grant. */
function agentOwn(definition: PersonalOsToolDefinition): PersonalOsToolDefinition {
  return { ...definition, workspaceAgentOwn: true };
}

/** The person's own setting or answer, made by an agent they direct. */
function directed(definition: PersonalOsToolDefinition): PersonalOsToolDefinition {
  return { ...definition, directed: true };
}

const calendarHostTool = agentOwn(write("calendar", calendarHostScopes));
const tasksHostTool = agentOwn(write("tasks", tasksHostScopes));
const workspaceHostTool = {
  ...write("mail", ["mail:read", "mail:write"]),
  coordinatorVariant: write("today", coordinatorHostScopes),
  calendarVariant: calendarHostTool,
  tasksVariant: tasksHostTool,
};

export function toolForScopes(
  definition: PersonalOsToolDefinition,
  scopes: ReadonlySet<AccessScope>,
) {
  if (definition.coordinatorVariant && isCoordinatorHostScopeSet([...scopes]))
    return definition.coordinatorVariant;
  if (definition.calendarVariant && isCalendarHostScopeSet([...scopes]))
    return definition.calendarVariant;
  if (definition.tasksVariant && isTasksHostScopeSet([...scopes])) return definition.tasksVariant;
  if (definition.requiredScopes.every((scope) => scopes.has(scope))) return definition;
  // Without Mail's permissions a broader connection can still host the others.
  const hosted = [
    definition.calendarVariant,
    definition.tasksVariant,
    definition.coordinatorVariant,
  ].find((variant) => variant?.requiredScopes.every((scope) => scopes.has(scope)));
  return hosted ?? definition;
}

/** A general write in the Tasks or Calendar agent's own workspace, hidden on its exact grant. */
function isWorkspaceAgentGeneralWrite(
  definition: PersonalOsToolDefinition,
  scopes: ReadonlySet<AccessScope>,
) {
  if (definition.readOnly || definition.workspaceAgentOwn) return false;
  if (definition.domain === "tasks") return isTasksHostScopeSet([...scopes]);
  if (definition.domain === "calendar") return isCalendarHostScopeSet([...scopes]);
  return false;
}

/**
 * The single discoverability and safety registry for Personal OS's MCP surface.
 * Feature modules own behavior; this catalog owns how that behavior is exposed.
 */
export const personalOsToolCatalog = {
  get_agent_account: read("assistant", []),
  register_agent_account: write("assistant", [], { idempotent: true, openWorld: false }),
  get_finance_profile: read("finances", ["finances:read"]),
  disconnect_texting: write("texting", ["texting:write", "texting:execute"], {
    policy: "approved_rule",
    destructive: true,
  }),
  list_workspace_sources: {
    ...read("assistant", ["mail:read", "calendar:read", "reminders:read"]),
    scopeMatch: "all",
  },
  sync_workspace_source: {
    ...write(
      "assistant",
      [
        "mail:write",
        "mail:execute",
        "calendar:write",
        "calendar:execute",
        "reminders:write",
        "tasks:write",
        "tasks:execute",
      ],
      { openWorld: true, policy: "approved_rule" },
    ),
    scopeMatch: "all",
  },
  disconnect_workspace_source: {
    ...write(
      "assistant",
      [
        "mail:write",
        "mail:execute",
        "calendar:write",
        "calendar:execute",
        "reminders:write",
        "tasks:write",
        "tasks:execute",
      ],
      { destructive: true, policy: "approved_rule" },
    ),
    scopeMatch: "all",
  },
  list_automation_host_connections: read("finances", ["finances:read", "finances:maintain"]),
  list_automation_host_schedules: read("finances", ["finances:read", "finances:maintain"]),
  create_automation_host_schedule: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  bind_automation_host_schedule: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  update_automation_host_schedule: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  cancel_automation_host_schedule: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  revoke_automation_host_schedule: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  list_finance_host_runs: read("finances", ["finances:read", "finances:maintain"]),
  list_finance_answer_continuations: read("finances", ["finances:read", "finances:maintain"]),
  bind_finance_answer_continuation: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "recover" },
  ),
  recover_finance_host_run: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "recover" },
  ),
  reconcile_finance_host_delivery: write(
    "finances",
    ["finances:read", "finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "recover" },
  ),
  get_notification_attempt: {
    ...read("texting", ["texting:read", "finances:read"], "inspect", { openWorld: false }),
    scopeMatch: "all",
  },
  get_notification_settings: read("texting", ["texting:read", "finances:read"]),
  get_texting_connection: read("texting", ["texting:read"]),
  update_notification_settings: write(
    "texting",
    ["texting:read", "finances:read", "texting:write", "texting:execute"],
    { policy: "approved_rule" },
  ),
  reset_finance_notification_settings: write(
    "texting",
    ["texting:read", "finances:read", "texting:write", "texting:execute"],
    { policy: "approved_rule" },
  ),
  download_mail_attachment: read("mail", ["mail:read"], "inspect", { openWorld: true }),
  get_finance_budget_policy_preview: read("finances", ["finances:read"]),
  get_calendar_settings: read("calendar", ["calendar:read"]),
  update_calendar_settings: write("calendar", ["calendar:write", "calendar:execute"], {
    policy: "approved_rule",
  }),
  search_calendar: read("calendar", ["calendar:read"]),
  get_task_settings: read("tasks", ["tasks:read"]),
  update_task_settings: write("tasks", ["tasks:write", "tasks:execute"], {
    policy: "approved_rule",
  }),
  search_tasks: read("tasks", ["tasks:read", "reminders:read"]),
  get_mail_settings: read("mail", ["mail:read"]),
  update_mail_settings: write("mail", ["mail:write", "mail:execute"], { policy: "approved_rule" }),
  search_mail: read("mail", ["mail:read"]),
  get_finance_settings: read("finances", ["finances:read"]),
  update_finance_settings: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  search_finance: read("finances", ["finances:read"]),
  get_finance_chat: read("finances", ["finances:read"]),
  publish_finance_chat_card: write(
    "finances",
    ["finances:read", "finances:write", "finances:maintain"],
    { policy: "preview", stage: "prepare", idempotent: true },
  ),
  get_finance_review_batch_continuation: read("finances", ["finances:read"], "verify"),
  get_finance_attention: read("finances", ["finances:read"]),
  get_finance_glance: read("finances", ["finances:read"]),
  get_finance_needs_you: read("finances", ["finances:read"]),
  get_finance_months: read("finances", ["finances:read"]),
  get_finance_payday: read("finances", ["finances:read"]),
  answer_finance_payday: write("finances", ["finances:read", "finances:write"], {
    policy: "approved_rule",
  }),
  mark_finance_payday_moved: write("finances", ["finances:read", "finances:write"], {
    policy: "approved_rule",
  }),
  undo_finance_payday_answer: write("finances", ["finances:read", "finances:write"], {
    policy: "approved_rule",
    stage: "recover",
  }),
  get_finance_person_facts: read("finances", ["finances:read"]),
  // Revision-checked estimates; only authenticated owner writes confirm a fact.
  set_finance_person_facts: write("finances", ["finances:read", "finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  get_finance_month_close: read("finances", ["finances:read"]),
  // Bookkeeping only: it freezes a finished month and never moves money.
  record_finance_month_close: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { idempotent: true, policy: "approved_rule" },
  ),
  get_finance_budget_start: read("finances", ["finances:read"]),
  get_finance_budget_start_preview: read("finances", ["finances:read"]),
  get_finance_opening_position: read("finances", ["finances:read"]),
  get_finance_evidence_refresh: read("finances", ["finances:read"], "verify"),
  get_finance_review_batch_undo: read("finances", ["finances:read"], "verify"),
  preview_finance_budget_start: write("finances", ["finances:read", "finances:write"], {
    policy: "preview",
    stage: "prepare",
    idempotent: true,
  }),
  prepare_finance_evidence_refresh: write(
    "finances",
    ["finances:read", "finances:write", "finances:maintain"],
    { policy: "preview", stage: "recover", idempotent: true },
  ),
  preview_finance_review_batch_undo: write("finances", ["finances:read", "finances:write"], {
    policy: "preview",
    stage: "prepare",
    idempotent: true,
  }),
  // Decided by Cooper, Dec 17 2026: an authorized agent records and undoes the
  // categories the person stated without a per-call approval, under the same
  // standing consent as agent categorization (active grant, review bypass).
  record_finance_stated_decisions: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { policy: "approved_rule", idempotent: false },
  ),
  undo_finance_stated_decision: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "recover", idempotent: false },
  ),
  execute_finance_review_batch_undo: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { policy: "approved_rule", idempotent: false },
  ),
  get_finance_review_backlog: read("finances", ["finances:read"]),
  list_finance_review_backlog_items: read("finances", ["finances:read"]),
  qualify_finance_maintenance_work: read("finances", ["finances:read"], "prepare", {
    openWorld: false,
  }),
  get_finance_review_batch: read("finances", ["finances:read"], "verify"),
  list_finance_review_batches: read("finances", ["finances:read"], "recover"),
  preview_finance_review_batch: write("finances", ["finances:read", "finances:write"], {
    policy: "preview",
    stage: "prepare",
    idempotent: true,
  }),
  execute_finance_review_batch: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    {
      policy: "approved_rule",
      idempotent: false,
    },
  ),
  get_finance_budget_policy: read("finances", ["finances:read"]),
  create_finance_budget_policy: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  revise_finance_budget_policy: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  disable_finance_budget_policy: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  designate_finance_budget_baseline: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  preview_finance_budget_policy: preview("finances", ["finances:read"]),
  create_finance_budget_revision_proposal: write(
    "finances",
    ["finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  get_finance_budget_revision_proposal: read("finances", ["finances:read"]),
  withdraw_finance_budget_revision_proposal: write(
    "finances",
    ["finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  save_finance_budget_policy_preview: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  create_finance_contextual_question: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  get_finance_contextual_question: read("finances", ["finances:read"]),
  answer_finance_contextual_question: write("finances", ["finances:write"], {
    policy: "approved_rule",
  }),
  approve_finance_action_review: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  dismiss_finance_action_review: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  list_mail_drafts: read("mail", ["mail:read"]),
  create_mail_draft: write("mail", ["mail:write"], { policy: "approved_rule" }),
  update_mail_draft: write("mail", ["mail:write"], { policy: "approved_rule" }),
  delete_mail_draft: write("mail", ["mail:write"], { policy: "approved_rule", destructive: true }),
  send_mail_draft: write("mail", ["mail:write", "mail:execute"], {
    policy: "approved_rule",
    destructive: true,
    openWorld: true,
    idempotent: false,
  }),
  reconcile_mail_draft: write("mail", ["mail:write", "mail:execute"], { policy: "approved_rule" }),
  activate_mail_rule: write("mail", ["mail:write", "mail:execute"], { policy: "approved_rule" }),
  get_mail_maintenance_run: read("mail", ["mail:read"]),
  get_mail_review: read("mail", ["mail:read"]),
  get_mail_thread_stewardship: read("mail", ["mail:read"]),
  preview_mail_response_brief: write("mail", ["mail:write"], { policy: "approved_rule" }),
  set_mail_disposition: write("mail", ["mail:write", "mail:execute"], { policy: "approved_rule" }),
  create_mail_obligation: write("mail", ["mail:write", "mail:execute"], {
    policy: "approved_rule",
  }),
  update_mail_obligation: write("mail", ["mail:write", "mail:execute"], {
    policy: "approved_rule",
  }),
  get_mail_question: read("mail", ["mail:read"]),
  list_mail_questions: read("mail", ["mail:read"]),
  list_mail_obligations: read("mail", ["mail:read"]),
  answer_mail_question: write("mail", ["mail:write", "mail:execute"], { policy: "approved_rule" }),
  answer_mail_questions: write("mail", ["mail:write", "mail:execute"], {
    policy: "approved_rule",
  }),
  create_mail_stewardship_feedback: write("mail", ["mail:write", "mail:execute"], {
    policy: "approved_rule",
  }),
  get_nohmi_context: read("assistant", [], "context"),
  find_nohmi_tools: read("assistant", [], "context"),
  run_nohmi_read: read("assistant", []),
  run_nohmi_change: write("assistant", [], { destructive: true, openWorld: true }),
  read_nohmi_guide: read("assistant", [], "context"),
  get_nohmi_setup: read("assistant", [], "context"),
  get_agent_setup_status: { ...read("assistant", [], "context"), compatibility: true },
  get_domain_profile: read("assistant", domainReadScopes),
  save_domain_profile: write("assistant", domainWriteScopes),
  list_attention_items: read("assistant", domainReadScopes),
  create_attention_item: write("assistant", domainWriteScopes),
  update_attention_item: write("assistant", domainWriteScopes),

  list_task_lists: read("tasks", ["tasks:read"]),
  get_task_list: read("tasks", ["tasks:read"]),
  create_task_list: write("tasks", ["tasks:write"], { idempotent: true }),
  update_task_list: write("tasks", ["tasks:write"]),
  archive_task_list: write("tasks", ["tasks:write"], { destructive: true }),
  list_task_projects: read("tasks", ["tasks:read"]),
  list_shared_projects: read("tasks", ["tasks:read"]),
  get_task_project: read("tasks", ["tasks:read"]),
  create_task_project: write("tasks", ["tasks:write"], { idempotent: true }),
  update_task_project: write("tasks", ["tasks:write"]),
  complete_task_project: write("tasks", ["tasks:write"]),
  cancel_task_project: write("tasks", ["tasks:write"]),
  archive_task_project: write("tasks", ["tasks:write"], { destructive: true }),
  preview_task_project_move: preview("tasks", ["tasks:read"]),
  move_task_project: write("tasks", ["tasks:write"], { destructive: true }),
  list_task_templates: read("tasks", ["tasks:read"]),
  save_task_template: write("tasks", ["tasks:write"], { idempotent: true }),
  update_task_template: write("tasks", ["tasks:write"]),
  use_task_template: write("tasks", ["tasks:write"], { idempotent: true }),
  undo_task_template_copy: write("tasks", ["tasks:write"], { idempotent: true }),
  list_tasks: read("tasks", ["tasks:read"]),
  list_task_workspace: { ...read("tasks", ["tasks:read", "reminders:read"]), scopeMatch: "all" },
  get_task: read("tasks", ["tasks:read"]),
  create_task: write("tasks", ["tasks:write"], { idempotent: true }),
  update_task: write("tasks", ["tasks:write"]),
  complete_task: write("tasks", ["tasks:write"]),
  assign_task: write("tasks", ["tasks:write"]),
  reopen_task: write("tasks", ["tasks:write"]),
  cancel_task: write("tasks", ["tasks:write"]),
  skip_task_occurrence: write("tasks", ["tasks:write"]),
  trash_task: write("tasks", ["tasks:write"], { destructive: true }),
  restore_task: write("tasks", ["tasks:write"]),
  preview_task_move: preview("tasks", ["tasks:read"]),
  move_task: write("tasks", ["tasks:write"], { destructive: true }),
  save_knowledge: write("knowledge", ["knowledge:read", "knowledge:write"], {
    policy: "approved_rule",
    idempotent: true,
  }),
  get_knowledge: read("knowledge", ["knowledge:read"]),
  update_knowledge: write("knowledge", ["knowledge:read", "knowledge:write"], {
    policy: "approved_rule",
    destructive: true,
  }),
  record_memory_use: write("knowledge", ["knowledge:read", "knowledge:write"], {
    policy: "approved_rule",
    idempotent: true,
  }),
  dream_memories: read("knowledge", ["knowledge:read"]),
  search_user_knowledge: read("knowledge", ["knowledge:read"]),
  merge_knowledge_tags: write("knowledge", ["knowledge:read", "knowledge:write"], {
    policy: "approved_rule",
    idempotent: true,
  }),
  get_context_for_intent: read("knowledge", ["knowledge:read"], "context"),
  list_goals: read("goals", ["goals:read"]),
  create_goal: write("goals", ["goals:write"]),
  update_goal: write("goals", ["goals:write"]),
  link_goal: write("goals", ["goals:write"]),
  unlink_goal: write("goals", ["goals:write"]),
  search_notes: read("notes", ["notes:read"]),
  get_note: read("notes", ["notes:read"]),
  list_notes_about: read("notes", ["notes:read"]),
  get_notes_upkeep: read("notes", ["notes:read"]),
  tidy_notes: write("notes", ["notes:write"]),
  create_note: write("notes", ["notes:write"]),
  edit_note: write("notes", ["notes:write"]),
  update_note: write("notes", ["notes:write"], { destructive: true }),
  list_motives: read("goals", ["goals:read"]),
  create_motive: write("goals", ["goals:write"]),
  list_activity: read("activity", ["audit:read"], "verify"),
  list_specialist_requests: read("today", ["today:delegate"]),
  ask_workspace_specialist: write("today", ["today:delegate", "today:publish"], {
    policy: "approved_rule",
    idempotent: true,
  }),
  claim_specialist_request: write("today", ["today:delegate"], { policy: "approved_rule" }),
  answer_specialist_request: write("today", ["today:delegate"], {
    policy: "approved_rule",
    idempotent: true,
  }),
  get_weekly_check_in: read("today", ["today:read"]),
  get_workspace_progress: read("today", ["today:read"]),
  save_weekly_check_in: write("today", ["today:read", "today:publish"], {
    policy: "approved_rule",
  }),
  get_week_plan: read("today", ["today:read", "tasks:read", "calendar:read"]),
  prepare_week_plan: write(
    "today",
    ["today:read", "tasks:read", "calendar:read", "today:publish"],
    {
      policy: "approved_rule",
    },
  ),
  skip_week_plan: write("today", ["today:read", "tasks:read", "calendar:read", "today:publish"], {
    policy: "approved_rule",
    idempotent: true,
  }),
  set_week_plan_automatic: write(
    "today",
    ["today:read", "tasks:read", "calendar:read", "today:publish"],
    {
      policy: "approved_rule",
      idempotent: true,
    },
  ),
  get_today_dashboard: read("today", ["today:read"]),
  get_today_glance: read("today", ["today:read"]),
  get_today_settings: read("today", ["today:read"]),
  update_today_settings: directed(write("today", ["today:read", "today:publish"])),
  list_schedule_suggestions: directed({
    ...read("today", ["tasks:read", "calendar:read"]),
    scopeMatch: "any",
  }),
  answer_schedule_suggestion: directed({
    ...write("today", ["tasks:write", "calendar:write"]),
    scopeMatch: "any",
  }),
  list_icons_and_colors: directed(read("assistant", domainReadScopes)),
  set_icon_and_color: directed(write("assistant", domainWriteScopes)),
  propose_schedule_decision: write("today", ["today:publish"], { policy: "approved_rule" }),
  publish_today_dashboard: write("today", ["today:read", "today:publish"], {
    policy: "approved_rule",
  }),
  get_daily_brief: read("today", ["automations:read"], "context"),

  create_calendar: write("calendar", ["calendar:write"], { policy: "approved_rule" }),
  update_calendar: write("calendar", ["calendar:write"], { policy: "approved_rule" }),
  delete_calendar: write("calendar", ["calendar:write"], {
    policy: "approved_rule",
    destructive: true,
  }),
  set_calendar_selection: write("calendar", ["calendar:write"], { policy: "approved_rule" }),
  get_calendar_status: read("calendar", ["calendar:read"]),
  get_calendar_review: read("calendar", ["calendar:read"]),
  get_calendar_today: read("calendar", ["calendar:read"]),
  list_calendars: read("calendar", ["calendar:read"]),
  list_events: read("calendar", ["calendar:read"]),
  list_event_copies: read("calendar", ["calendar:read"]),
  get_event: read("calendar", ["calendar:read"]),
  preview_calendar_commitment: preview("calendar", ["calendar:read"]),
  create_event: write("calendar", ["calendar:write"], { openWorld: true }),
  update_event: write("calendar", ["calendar:write"], { openWorld: true }),
  block_event: write("calendar", ["calendar:write"], { openWorld: true }),
  set_event_block_privacy: write("calendar", ["calendar:write"], { openWorld: true }),
  unblock_event: write("calendar", ["calendar:write"], {
    destructive: true,
    openWorld: true,
  }),
  delete_event: write("calendar", ["calendar:write"], {
    destructive: true,
    openWorld: true,
  }),
  restore_event: write("calendar", ["calendar:write"], { openWorld: true }),
  create_calendar_attention_item: write("calendar", ["calendar:write"]),
  add_calendar_event_from_mail: agentOwn(
    write("calendar", ["calendar:read", "calendar:write", "mail:read"], {
      policy: "approved_rule",
    }),
  ),
  surface_calendar_conflict: agentOwn(
    write("calendar", ["calendar:read", "calendar:write", "mail:read"], {
      policy: "approved_rule",
      idempotent: true,
    }),
  ),
  list_calendar_agent_events: read("calendar", ["calendar:read"]),
  suggest_task_from_mail: agentOwn(
    write("tasks", ["tasks:read", "tasks:write"], {
      policy: "approved_rule",
      idempotent: true,
    }),
  ),
  close_out_task: agentOwn(
    write("tasks", ["tasks:read", "tasks:write"], {
      policy: "approved_rule",
      idempotent: true,
    }),
  ),
  ask_about_stale_task: agentOwn(
    write("tasks", ["tasks:read", "tasks:write"], {
      policy: "approved_rule",
      idempotent: true,
    }),
  ),
  plan_week_tasks: agentOwn(
    write("tasks", ["tasks:read", "tasks:write"], {
      policy: "approved_rule",
      idempotent: true,
    }),
  ),
  list_week_task_picks: read("tasks", ["tasks:read"]),
  list_tasks_agent_items: read("tasks", ["tasks:read"]),
  answer_tasks_agent_item: write("tasks", ["tasks:write"]),
  undo_tasks_agent_item: agentOwn(
    write("tasks", ["tasks:write"], {
      stage: "recover",
      idempotent: true,
    }),
  ),
  undo_calendar_agent_event: agentOwn(
    write("calendar", ["calendar:write"], {
      stage: "recover",
      destructive: true,
      idempotent: true,
      openWorld: true,
    }),
  ),

  list_mailboxes: read("mail", ["mail:read"]),
  get_mail_setup_context: read("mail", ["mail:read"], "context"),
  get_mail_navigation_counts: read("mail", ["mail:read"]),
  list_mail: read("mail", ["mail:read"]),
  read_mail: read("mail", ["mail:read"]),
  list_mail_rules: read("mail", ["mail:read"]),
  preview_mail_rule: preview("mail", ["mail:read"]),
  review_mail_rule: read("mail", ["mail:read"], "verify"),
  update_mail: write("mail", ["mail:write"], { openWorld: true }),
  bulk_update_mail: write("mail", ["mail:write"], { openWorld: true }),
  get_mail_rule_summary: read("mail", ["mail:read"]),
  get_mail_glance: read("mail", ["mail:read"]),
  get_mail_recap: read("mail", ["mail:read"]),
  undo_mail_recap_item: write("mail", ["mail:write"], { openWorld: true }),
  get_mail_learning: read("mail", ["mail:read"]),
  answer_mail_learning: write("mail", ["mail:write"]),
  get_mail_sender_screening: read("mail", ["mail:read"]),
  list_screened_mail_senders: read("mail", ["mail:read"]),
  screen_mail_sender: write("mail", ["mail:write"]),
  list_waiting_mail_senders: read("mail", ["mail:read"]),
  screen_mail_senders: write("mail", ["mail:write"]),
  clear_mail_need: write("mail", ["mail:write"]),
  summarize_mail: write("mail", ["mail:write"]),
  keep_mail_in_inbox: write("mail", ["mail:write"]),
  snooze_mail: write("mail", ["mail:write"]),
  unsnooze_mail: write("mail", ["mail:write"]),
  create_mail_attention_item: write("mail", ["mail:write"]),
  create_mail_rule: write("mail", ["mail:write"], { openWorld: true }),
  update_mail_rule: write("mail", ["mail:write"]),
  get_managed_mail_decision: read("mail", ["mail:read"]),
  remove_managed_mail_list_message: write("mail", ["mail:read", "mail:write"]),
  list_mail_inbox_statuses: read("mail", ["mail:read"]),
  get_saved_mail_views: read("mail", ["mail:read"]),
  change_mail_view: write("mail", ["mail:read", "mail:write"], {
    policy: "approved_rule",
    destructive: true,
    idempotent: false,
    openWorld: false,
  }),
  get_managed_mail_state: read("mail", ["mail:read"]),
  get_managed_mail_host_setup: read("mail", ["mail:read"]),
  get_agent_setup: read("assistant", []),
  finish_agent_setup: write("assistant", [], { idempotent: true, openWorld: false }),
  start_agent_run: write("assistant", [], { openWorld: false, policy: "approved_rule" }),
  finish_agent_run: write("assistant", [], {
    idempotent: true,
    openWorld: false,
    policy: "approved_rule",
  }),
  post_agent_message: write("assistant", ["mail:write", "tasks:write", "calendar:write"], {
    idempotent: true,
    openWorld: false,
    policy: "approved_rule",
  }),
  list_computers: directed(read("assistant", [])),
  add_computer: directed(write("assistant", [], { openWorld: false })),
  run_computer_action: directed(write("assistant", [], { openWorld: false })),
  list_automations: read("assistant", []),
  create_automation: write("assistant", [], { openWorld: false }),
  update_automation: write("assistant", [], { openWorld: false }),
  remove_automation: write("assistant", [], {
    destructive: true,
    idempotent: true,
    openWorld: false,
  }),
  finish_automation_setup: write("assistant", [], { idempotent: true, openWorld: false }),
  start_automation_run: write("assistant", [], { openWorld: false, policy: "approved_rule" }),
  finish_automation_run: write("assistant", [], {
    idempotent: true,
    openWorld: false,
    policy: "approved_rule",
  }),
  register_workspace_agent: workspaceHostTool,
  load_workspace_instructions: workspaceHostTool,
  register_managed_mail_host: write("mail", ["mail:read", "mail:write"]),
  process_workspace_chat: {
    ...write("mail", ["mail:read", "mail:write"]),
    calendarVariant: calendarHostTool,
    tasksVariant: tasksHostTool,
  },
  process_mail_chat: write("mail", ["mail:read", "mail:write"]),
  load_mail_host_instructions: write("mail", ["mail:read", "mail:write"]),
  publish_mail_inbox_status: write("mail", ["mail:read", "mail:write"], {
    policy: "approved_rule",
    idempotent: true,
  }),

  create_managed_mail_list: write("mail", ["mail:read", "mail:write"]),
  update_managed_mail_list: write("mail", ["mail:read", "mail:write"]),
  add_managed_mail_list_message: write("mail", ["mail:read", "mail:write"]),
  put_managed_mail_decision: write("mail", ["mail:read", "mail:write"]),
  get_mail_status: {
    ...read("mail", ["mail:read"]),
    idempotent: true,
    openWorld: false,
  },
  update_mail_preferences: directed(write("mail", ["mail:read", "mail:write"])),
  answer_mail_decision: directed(write("mail", ["mail:read", "mail:write"])),
  answer_mail_suggestion: directed(write("mail", ["mail:read", "mail:write"])),
  mark_mail_list_read: directed(write("mail", ["mail:read", "mail:write"])),
  delete_managed_mail_list: directed(
    write("mail", ["mail:read", "mail:write"], { destructive: true }),
  ),
  decline_mail_rule: directed(write("mail", ["mail:read", "mail:write"])),
  maintain_mail: write("mail", ["mail:write"], {
    idempotent: false,
    openWorld: true,
    policy: "approved_rule",
    stage: "commit",
  }),

  list_reminders: read("reminders", ["reminders:read"]),
  list_trackers: read("tracking", ["tracking:read"]),
  list_habits: read("tracking", ["tracking:read"]),
  list_observation_history: read("tracking", ["tracking:read"]),
  save_habit: directed(write("tracking", ["tracking:read", "tracking:write"])),
  log_habit: directed(write("tracking", ["tracking:read", "tracking:write"])),
  remove_habit_entry: directed(write("tracking", ["tracking:read", "tracking:write"])),
  answer_habit_suggestion: directed(write("tracking", ["tracking:read", "tracking:write"])),
  run_habit_timer: directed(write("tracking", ["tracking:read", "tracking:write"])),
  list_rituals: read("tracking", ["tracking:read"]),
  save_ritual: directed(write("tracking", ["tracking:read", "tracking:write"])),
  get_reminder_settings: directed(read("reminders", ["reminders:read"])),
  update_reminder_settings: directed(write("reminders", ["reminders:read", "reminders:write"])),
  get_reminder: read("reminders", ["reminders:read"]),
  preview_overdue_reminder_deferral: preview("reminders", ["reminders:read"]),
  create_reminder: write("reminders", ["reminders:write"]),
  create_reminder_attention_item: write("reminders", ["reminders:write"]),
  update_reminder: write("reminders", ["reminders:write"]),
  complete_reminder: write("reminders", ["reminders:write"]),
  delete_reminder: write("reminders", ["reminders:write"], {
    destructive: true,
  }),
  restore_reminder: write("reminders", ["reminders:write"]),

  get_finance_configuration: read("finances", ["finances:read"]),
  get_finance_budget_pace: read("finances", ["finances:read"]),
  get_finance_position: read("finances", ["finances:read"]),
  list_finance_review_history: read("finances", ["finances:read"]),
  get_finance_review_history_item: read("finances", ["finances:read"]),
  get_finance_maintenance_run: read("finances", ["finances:read"]),
  list_finance_questions: read("finances", ["finances:read"]),
  list_finance_action_reviews: read("finances", ["finances:read"]),
  list_finance_budget_policies: read("finances", ["finances:read"]),
  create_finance_account: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  create_finance_category: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  request_finance_account_repair: write("finances", ["finances:read", "finances:write"], {
    idempotent: true,
    openWorld: true,
    policy: "preview",
    stage: "recover",
  }),
  get_finance_account_repair: read("finances", ["finances:read"]),
  apply_finance_account_repair: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { idempotent: true, policy: "approved_rule", stage: "recover" },
  ),
  explain_finance_upkeep_blocker: read("finances", ["finances:read"], "verify"),
  find_finance_leftover_accounts: read("finances", ["finances:read"], "verify"),
  find_finance_missing_source_facts: read("finances", ["finances:read"], "verify"),
  find_finance_stale_balances: read("finances", ["finances:read"], "verify"),
  get_finance_connection_health: read("finances", ["finances:read"], "verify"),
  get_activity_volume: read("activity", ["audit:read"], "verify"),
  get_finance_account_duplicate_preview: preview("finances", ["finances:read"]),
  resolve_finance_account_duplicate: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
    destructive: true,
    idempotent: true,
    openWorld: false,
  }),
  disconnect_finance_account: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
    destructive: true,
  }),
  delete_finance_account: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
    destructive: true,
  }),
  get_finance_guided_setup: read("finances", ["finances:read"], "context"),
  get_finance_playbook: read("finances", ["finances:read"], "context"),
  get_finance_automation_settings: read("finances", ["finances:read"]),
  get_finance_status: {
    ...read("finances", ["finances:read"]),
    idempotent: true,
    openWorld: false,
  },
  compare_finance_scenarios: preview("finances", ["finances:read"]),
  set_finance_budget_plan: write("finances", ["finances:write"], { policy: "approved_rule" }),
  set_finance_transaction_breakdown: write("finances", ["finances:write"]),
  list_finance_reimbursements: read("finances", ["finances:read"]),
  reconcile_finance_reimbursement: write("finances", ["finances:write"], {
    destructive: true,
    policy: "approve_each",
  }),
  admit_finance_provider_source_facts: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { policy: "approved_rule", openWorld: true, idempotent: true },
  ),
  read_finance_provider_transaction_evidence: read("finances", ["finances:read"], "inspect", {
    openWorld: true,
  }),
  get_finance_spending: read("finances", ["finances:read"], "inspect", { openWorld: false }),
  list_finance_spending_transactions: read("finances", ["finances:read"], "inspect", {
    openWorld: false,
  }),
  get_finance_continuations: read("finances", ["finances:maintain"]),
  get_finance_conversation_evidence: read(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    "inspect",
    { openWorld: false },
  ),
  begin_finance_conversation_turn: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "inspect", idempotent: true, openWorld: false },
  ),
  acknowledge_finance_conversation_turn: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "verify", idempotent: true, openWorld: false },
  ),
  reply_to_finance_conversation_turn: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "commit", idempotent: true, openWorld: false },
  ),
  get_finance_conversation_batch: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "inspect", idempotent: true, openWorld: false },
  ),
  acknowledge_finance_conversation_batch: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "verify", idempotent: true, openWorld: false },
  ),
  reply_to_finance_conversation_batch: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "commit", idempotent: true, openWorld: false },
  ),
  exchange_finance_conversation_challenge: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "verify", idempotent: true, openWorld: false },
  ),
  load_finance_host_instructions: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "inspect", idempotent: true, openWorld: false },
  ),
  acknowledge_finance_host_instructions: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "verify", idempotent: true, openWorld: false },
  ),
  get_finance_host_instruction_history: read(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    "inspect",
    { openWorld: false },
  ),
  get_finance_agent_steps: read("finances", ["finances:read"], "inspect", { openWorld: false }),
  get_finance_host_prompt_history: read("finances", ["finances:maintain"], "inspect", {
    openWorld: false,
  }),
  get_finance_host_prompt: read("finances", ["finances:maintain"], "inspect", { openWorld: false }),
  issue_finance_host_prompt: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    {
      policy: "approved_rule",
      idempotent: true,
      openWorld: false,
      stage: "prepare",
    },
  ),
  get_finance_budget_baseline_qualification: read("finances", ["finances:read"], "inspect", {
    openWorld: false,
  }),
  prepare_finance_budget_baseline_qualification: write("finances", ["finances:write"], {
    policy: "preview",
    stage: "prepare",
    idempotent: true,
    openWorld: false,
  }),
  observe_finance_host_schedule: write("finances", ["finances:maintain"], {
    policy: "approved_rule",
  }),
  maintain_finances: write("finances", ["finances:maintain"], {
    idempotent: false,
    openWorld: false,
    policy: "approved_rule",
    stage: "commit",
  }),
  get_finance_ledger_challenge: read("finances", ["finances:maintain"]),
  submit_finance_ledger_challenge: write("finances", ["finances:maintain"], {
    idempotent: true,
    openWorld: false,
    policy: "approved_rule",
    stage: "commit",
  }),
  get_finance_period_review: read("finances", ["finances:read"], "inspect", {
    presentation: "finance_period_verification",
  }),
  get_finance_wealth_summary: read("finances", ["finances:read"]),
  get_finance_cashflow: read("finances", ["finances:read"]),
  get_finance_ledger_health: read("finances", ["finances:read"]),
  review_finance_receipt: read("finances", ["finances:read"]),
  list_finance_transactions: read("finances", ["finances:read"]),
  get_finance_categories: read("finances", ["finances:read"]),
  get_finance_budget_status: read("finances", ["finances:read"]),
  list_finance_merchants: read("finances", ["finances:read"]),
  get_finance_review_queue: read("finances", ["finances:read"], "inspect"),
  propose_finance_categorizations: preview("finances", ["finances:read"]),
  apply_finance_categorizations: write("finances", ["finances:write"], {
    policy: "approved_rule",
  }),
  // A bounded answer can conditionally replace allocations or create/match a
  // reimbursement case. The API still chooses applied versus pending review.
  answer_finance_question: write("finances", ["finances:write"], {
    destructive: true,
    policy: "approve_each",
  }),
  // Deprecated compatibility alias for answer_finance_question.
  resolve_finance_review: write("finances", ["finances:write"], {
    destructive: true,
    policy: "approve_each",
  }),
  update_finance_recurring_obligation: write("finances", ["finances:write"], {
    policy: "approved_rule",
  }),
  resolve_finance_alert: write("finances", ["finances:write"], { policy: "approved_rule" }),
  update_finance_merchant: write("finances", ["finances:write"], { policy: "approved_rule" }),
  merge_finance_merchants: write("finances", ["finances:write"], {
    policy: "approved_rule",
    destructive: true,
  }),
  create_finance_budget: write("finances", ["finances:write"], { policy: "approved_rule" }),
  manage_finance_budget_bucket: write("finances", ["finances:write"], { policy: "approved_rule" }),
  update_finance_transaction: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
  }),
  update_finance_income_stream: write("finances", ["finances:write"], {
    policy: "approved_rule",
  }),
  update_finance_profile: write("finances", ["finances:write"], { policy: "approved_rule" }),
  refresh_finance_insights: write("finances", ["finances:write"], {
    policy: "approved_rule",
  }),
  get_finance_overview: read("finances", ["finances:read"], "context"),
  create_finance_attention_item: write("finances", ["finances:write"]),
  get_finance_onboarding: read("finances", ["finances:read"], "inspect", { openWorld: false }),
  save_finance_onboarding_answers: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
    stage: "commit",
    idempotent: true,
    openWorld: false,
  }),
  complete_finance_onboarding: write("finances", ["finances:write", "finances:execute"], {
    policy: "approved_rule",
    stage: "commit",
    idempotent: true,
    openWorld: false,
  }),
  setup_finances: write("finances", ["finances:write"], { policy: "approved_rule" }),
  get_finance_maintenance_execution_authorization: read(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    "inspect",
    { openWorld: false },
  ),
  refresh_finance_maintenance_execution_authorization: write(
    "finances",
    ["finances:maintain", "finances:write", "finances:execute"],
    { policy: "approved_rule", stage: "commit", idempotent: true, openWorld: false },
  ),
  get_finance_maintenance_history: read("finances", ["finances:read"]),
  get_financial_profile: read("finances", ["finances:read"]),
  update_financial_profile: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  get_finance_budget: read("finances", ["finances:read"], "inspect", {
    presentation: "finance_budget",
  }),
  revise_finance_budget: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  approve_finance_budget: write("finances", ["finances:write", "finances:execute"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  list_finance_goals: read("finances", ["finances:read"]),
  manage_finance_goal: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  get_finance_inbox: read("finances", ["finances:read"], "inspect", {
    presentation: "finance_review",
  }),
  answer_finance_review: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  undo_finance_review_answer: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
    stage: "recover",
  }),
  get_finance_snapshot: read("finances", ["finances:read"], "context", {
    presentation: "finance_snapshot",
  }),
  export_finance_data: read("finances", ["finances:read"]),
  list_finance_accounts: read("finances", ["finances:read"]),
  list_finance_budget_buckets: read("finances", ["finances:read"]),
  get_finance_category_budget_status: read("finances", ["finances:read"]),
  get_finance_connection_capabilities: read("finances", ["finances:read"]),
  resolve_finance_transaction_review: write(
    "finances",
    ["finances:read", "finances:write", "finances:execute"],
    { policy: "approved_rule" },
  ),
  complete_finance_account_connection: write("finances", ["finances:write", "finances:execute"], {
    openWorld: true,
    idempotent: true,
    policy: "approved_rule",
  }),
  start_finance_account_connection: write("finances", ["finances:write", "finances:execute"], {
    idempotent: true,
    openWorld: true,
    policy: "approved_rule",
  }),
  sync_finance_accounts: write("finances", ["finances:write", "finances:execute"], {
    openWorld: true,
    policy: "approved_rule",
  }),
  get_finance_account_connection: read("finances", ["finances:read"]),
  update_finance_account: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  add_finance_transaction: write("finances", ["finances:write"], {
    policy: "approved_rule",
  }),
  get_finance_transaction: read("finances", ["finances:read"]),
  remove_finance_transaction: write("finances", ["finances:write"], {
    destructive: true,
    idempotent: true,
    policy: "approved_rule",
  }),
  split_finance_transaction: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  classify_finance_transactions: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  link_finance_transactions: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  import_finance_transactions: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  list_finance_rules: read("finances", ["finances:read"]),
  manage_finance_rule: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),
  list_finance_recurring_items: read("finances", ["finances:read"]),
  manage_finance_recurring_item: write("finances", ["finances:write"], {
    idempotent: true,
    policy: "approved_rule",
  }),

  get_cloud_storage: directed(read("storage", ["storage:read"])),
  search_cloud_files: directed(read("storage", ["storage:read"])),
  open_cloud_file: directed(read("storage", ["storage:read"], "inspect", { openWorld: true })),
  organize_cloud_files: directed(
    write("storage", ["storage:read", "storage:write"], { destructive: true, openWorld: true }),
  ),
  undo_cloud_change: directed(
    write("storage", ["storage:read", "storage:write"], { openWorld: true, stage: "recover" }),
  ),
  list_x_bookmarks: read("bookmarks", ["bookmarks:read"]),
  sync_x_bookmarks: write("bookmarks", ["bookmarks:read"], { openWorld: true }),

  claim_texting_agent_run: {
    ...write("texting", ["texting:read", "texting:write", "texting:execute"], {
      openWorld: false,
      policy: "approved_rule",
    }),
    scopeMatch: "all",
  },
  checkpoint_texting_agent_run: {
    ...write("texting", ["texting:read", "texting:write", "texting:execute"], {
      openWorld: false,
      policy: "approved_rule",
    }),
    scopeMatch: "all",
  },
  reply_to_texting_agent_run: {
    ...write("texting", ["texting:read", "texting:write", "texting:execute"], {
      openWorld: true,
      policy: "approved_rule",
    }),
    scopeMatch: "all",
  },
  read_text_conversation: read("texting", ["texting:read"]),
  get_texting_finance_reply_status: {
    ...read("texting", ["texting:read", "finances:read"]),
    scopeMatch: "all",
  },
  send_text_message: write("texting", ["texting:write"], {
    openWorld: true,
    policy: "approved_rule",
  }),
} satisfies Record<string, PersonalOsToolDefinition>;

export type PersonalOsToolName = keyof typeof personalOsToolCatalog;

export function canDiscoverTool(
  definition: PersonalOsToolDefinition,
  scopes: ReadonlySet<AccessScope>,
  readOnly: boolean,
  includeCompatibility = false,
): boolean {
  definition = toolForScopes(definition, scopes);
  if (definition.compatibility && !includeCompatibility) return false;
  if (isWorkspaceAgentGeneralWrite(definition, scopes)) return false;
  if (definition.directed && isScheduledAgentScopeSet([...scopes])) return false;
  if (readOnly && !definition.readOnly) return false;
  if (definition.requiredScopes.length === 0) return true;
  if (definition.scopeMatch === "all")
    return definition.requiredScopes.every((scope) => scopes.has(scope));
  return definition.requiredScopes.some((scope) => scopes.has(scope));
}

/** Ways to reach a tool that is not listed. They add no ability, so they are not counted as one. */
export const moreToolNames = ["find_nohmi_tools", "run_nohmi_read", "run_nohmi_change"] as const;

export function availableToolNames(
  scopes: ReadonlySet<AccessScope>,
  readOnly: boolean,
  includeCompatibility = false,
): PersonalOsToolName[] {
  return (Object.entries(personalOsToolCatalog) as [PersonalOsToolName, PersonalOsToolDefinition][])
    .filter(([name]) => !(moreToolNames as readonly string[]).includes(name))
    .filter(([, definition]) => canDiscoverTool(definition, scopes, readOnly, includeCompatibility))
    .map(([name]) => name);
}
