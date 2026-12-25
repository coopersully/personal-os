import { z } from "zod";
import { agentLastRunSchema, agentSetupPendingSchema } from "./agent-setup.js";
import {
  automationHostSurfaceSchema,
  automationHostTriggerSchema,
} from "./automation-host-continuation.js";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { workspaceAgentKeys } from "./workspace-agents.js";

/**
 * What nohmi's agents have been doing: which are on, when they ran, and how much each run changed.
 * A run is a load of an agent's current instructions, which every hourly invocation starts with.
 * Everything here is counted from saved history; nothing is estimated.
 */
export const agentOverviewQuerySchema = z.object({
  /** Runs from this moment on. The server never looks back further than two days. */
  since: isoDateTimeSchema,
});

export const agentRunSchema = z.object({
  id: idSchema,
  agent: z.enum(workspaceAgentKeys),
  at: isoDateTimeSchema,
  /** Records changed by the agent between this run and its next one. */
  changes: z.int().nonnegative(),
  /** The workspace maintenance this run started ended in a failure. */
  failed: z.boolean(),
});
export type AgentRun = z.infer<typeof agentRunSchema>;

export const agentOverviewStepSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** `yours` is a step the person wrote or reworded. */
  owner: z.enum(["nohmi", "yours"]),
  enabled: z.boolean(),
});
export type AgentOverviewStep = z.infer<typeof agentOverviewStepSchema>;

export const agentOverviewAgentSchema = z.object({
  agent: z.enum(workspaceAgentKeys),
  /** `off` has no schedule; `setup` is registered but its app has not confirmed it yet. */
  state: z.enum(["on", "paused", "setup", "off"]),
  surface: automationHostSurfaceSchema.nullable(),
  trigger: automationHostTriggerSchema.nullable(),
  lastRunAt: isoDateTimeSchema.nullable(),
  /** When its app is next expected to run it, if known. */
  nextRunAt: isoDateTimeSchema.nullable(),
  /** The person asked for it, or for a new cadence, and their agent's app hasn't set it up yet. */
  pending: agentSetupPendingSchema.nullable(),
  /** What the last run said it did. Null until a run reports. */
  lastRun: agentLastRunSchema.nullable(),
  steps: z.array(agentOverviewStepSchema),
  /** What it changed since `since`, by activity action, most first. */
  changes: z.array(z.object({ action: z.string(), count: z.int().positive() })),
});
export type AgentOverviewAgent = z.infer<typeof agentOverviewAgentSchema>;

export const agentOverviewSchema = z.object({
  since: isoDateTimeSchema,
  asOf: isoDateTimeSchema,
  agents: z.array(agentOverviewAgentSchema),
  runs: z.array(agentRunSchema),
});
export type AgentOverview = z.infer<typeof agentOverviewSchema>;

/**
 * Activity that keeps nohmi running rather than changing anything a person would look for:
 * source syncs, instruction loads, check-ins, reads, bookkeeping and what follows from another change. The same pattern runs in PostgreSQL,
 * so it stays within the syntax both understand.
 */
export const routineActivityPattern =
  "(^|[._])(synced|sync_requested|sync_health_initialized|instructions_loaded|insights_refreshed|recurring_refreshed|income_stream_refreshed|read|volume)$|_projected$|[.]host_(schedule|delivery|run|answer|prompt)[.]|[.]run_retired$|[.]maintenance_|^texting[.]agent[.](claim|checkpoint)$|[.]export[.]|_reconciled$|[.]reconciled$|" +
  // Bookkeeping: checks, queues and repairs that need nobody and change nothing a person sees.
  "[.]budget_baseline_|[.]budget_policy[.](baseline_confirmed|preview_saved)$|[.]legacy_ledger_|[.]provider_item_|" +
  "[.]plaid_cursor_|[.]evidence_refresh[.]|[.]source_facts_|[.](alert|review|transfer_candidate)_queued$|" +
  "[.]transfer_heuristic_|[.]relationship_retired$|^finance[.]reimbursement_bank_|^finance_conversation_|" +
  "^finance_review_batch[.]continuation_|_requeued$|[.]durable_state_changed$|^mail_calendar_intake[.]|" +
  "[.]source_unavailable$|_by_(connector|full_sync)$|[.]attention[.]detached$|[.]demoted_unapproved$|" +
  "^ritual[.](definition_zone|occurrence_expiry)_changed$|[.]connection_linked$|" +
  // A project or list takes its tasks along; only what the person moved is worth a row.
  "_with_(list|project)$|[.]moved_from_completed_project$";
const routine = new RegExp(routineActivityPattern);
export const isRoutineActivity = (action: string) => routine.test(action);
