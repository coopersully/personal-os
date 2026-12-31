import { z } from "zod";
import {
  type AutomationHostSurface,
  type AutomationHostTrigger,
  automationHostSurfaceSchema,
  automationHostTriggerSchema,
} from "./automation-host-continuation.js";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { wordList } from "./word-list.js";

/**
 * Turning one of nohmi's agents on. The person asks in nohmi, their agent's app creates the
 * scheduled task, and every run starts and finishes here by agent name, so nothing has to be
 * copied by hand. See docs/product/automation-hosts.md.
 */

/** Finances turns on through its own page, which also sets what it may do with money. */
export const hostedAgentKeys = ["coordinator", "mail", "tasks", "calendar", "notes"] as const;
export type HostedAgentKey = (typeof hostedAgentKeys)[number];
export const hostedAgentKeySchema = z.enum(hostedAgentKeys);

/** How often an agent runs, in the words the person picks from. */
export const agentCadenceSchema = z.enum(["hourly", "three_daily", "daily"]);
export type AgentCadence = z.infer<typeof agentCadenceSchema>;

/** Agents run a few minutes apart, and the coordinator last, so it reads their results. */
const agentMinutes: Record<HostedAgentKey, number> = {
  mail: 5,
  tasks: 15,
  calendar: 25,
  notes: 35,
  coordinator: 45,
};
const cadenceHours: Record<AgentCadence, readonly number[]> = {
  hourly: Array.from({ length: 24 }, (_, hour) => hour),
  three_daily: [7, 12, 17],
  daily: [7],
};
/** Notes is tidied while the person sleeps, so nothing moves under their hands. */
const nightHour = 3;
const cadenceMinutes: Record<AgentCadence, number> = {
  hourly: 60,
  three_daily: 480,
  daily: 1440,
};
const twoDigits = (value: number) => String(value).padStart(2, "0");

/** Codex repeats on an interval; Claude runs at local times. Notes is always once a day. */
export function agentCadenceTrigger(
  agent: HostedAgentKey,
  cadence: AgentCadence,
  surface: AutomationHostSurface,
  timeZone: string,
): AutomationHostTrigger {
  const often = agent === "notes" ? "daily" : cadence;
  if (surface === "codex_desktop")
    return {
      type: "recurring",
      recurrence: { type: "interval", everyMinutes: cadenceMinutes[often], timeZone },
    };
  return {
    type: "scheduled",
    localTimes: (agent === "notes" ? [nightHour] : cadenceHours[often]).map(
      (hour) => `${twoDigits(hour)}:${twoDigits(agentMinutes[agent])}`,
    ),
    timeZone,
  };
}

/** Name of the scheduled task in the person's app, so a second setup finds the first. */
export const agentTaskNames: Record<HostedAgentKey, string> = {
  mail: "nohmi Mail",
  tasks: "nohmi Tasks",
  calendar: "nohmi Calendar",
  notes: "nohmi Notes",
  coordinator: "nohmi Coordinator",
};

/** What the person sends to their agent. Everything technical comes from nohmi itself. */
export function agentSetupRequest(agents: readonly HostedAgentKey[]) {
  const names = agents.map((agent) => agentTaskNames[agent].replace("nohmi ", ""));
  const list = wordList(names);
  const several = names.length > 1;
  return `Turn on my nohmi ${list} ${several ? "agents" : "agent"}. Using my nohmi connector, call get_agent_setup and follow its steps${several ? " for each one" : ""}. It creates ${several ? "a scheduled task for each" : "one scheduled task"}, then does a first run here so I can see it work.`;
}

/** The person asked for these agents. It stays pending until their agent's app sets them up. */
export const requestAgentSetupSchema = z
  .object({
    agents: z
      .array(hostedAgentKeySchema)
      .min(1)
      .max(hostedAgentKeys.length)
      .refine((agents) => new Set(agents).size === agents.length, "Name each agent once."),
    hostSurface: automationHostSurfaceSchema,
    cadence: agentCadenceSchema,
  })
  .strict();
export type RequestAgentSetupInput = z.input<typeof requestAgentSetupSchema>;
export type AgentSetupRequest = { request: string };

export const agentSetupPendingSchema = z.object({
  surface: automationHostSurfaceSchema,
  trigger: automationHostTriggerSchema,
  requestedAt: isoDateTimeSchema,
});
export type AgentSetupPending = z.infer<typeof agentSetupPendingSchema>;

export const readAgentSetupSchema = z.object({ agent: hostedAgentKeySchema.optional() }).strict();
export type ReadAgentSetupInput = z.input<typeof readAgentSetupSchema>;

/** One agent's setup, written for the agent's app that is about to create its scheduled task. */
export type AgentSetupPlan = {
  agent: HostedAgentKey;
  state: "on" | "off";
  /** Why this connection can't run it yet, for the person. Null when it can. */
  blocked: string | null;
  taskName: string;
  surface: AutomationHostSurface;
  trigger: AutomationHostTrigger;
  /** The same times as a cron line in the trigger's time zone. */
  cron: string | null;
  /** The scheduled task's whole prompt. */
  prompt: string;
  /** The scheduled task already saved for this agent. Update it instead of adding another. */
  existingTaskId: string | null;
};
export type AgentSetupPlans = { plans: AgentSetupPlan[]; steps: string[] };

export const finishAgentSetupSchema = z
  .object({
    agent: hostedAgentKeySchema,
    hostSurface: automationHostSurfaceSchema,
    /** The scheduled task's own ID, when the app shows one. */
    hostAutomationId: z.string().trim().min(1).max(240).optional(),
  })
  .strict();
export type FinishAgentSetupInput = z.input<typeof finishAgentSetupSchema>;
export type FinishAgentSetupResult = {
  agent: HostedAgentKey;
  state: "on";
  nextExpectedAt: string | null;
  next: string;
};

export const startAgentRunSchema = z.object({ agent: hostedAgentKeySchema }).strict();
export type StartAgentRunInput = z.input<typeof startAgentRunSchema>;
export type StartAgentRunResult =
  | { state: "off"; instructions: string }
  | {
      state: "on";
      runId: string;
      scheduleId: string;
      expectedVersion: number;
      startedAt: string;
      /** Read everything from here on. It reaches back past any run that never finished. */
      since: string;
      instructions: string;
      channels?: unknown;
    };

export const agentRunOutcomeSchema = z.enum(["changed", "nothing", "failed"]);
export type AgentRunOutcome = z.infer<typeof agentRunOutcomeSchema>;
export const finishAgentRunSchema = z
  .object({
    runId: idSchema,
    outcome: agentRunOutcomeSchema,
    summary: z.string().trim().min(1).max(280),
  })
  .strict();
export type FinishAgentRunInput = z.input<typeof finishAgentRunSchema>;
export type FinishAgentRunResult = { runId: string; finishedAt: string };

/** Agents that speak in a workspace channel of their own. */
export const agentMessageKeySchema = z.enum(["mail", "tasks", "calendar"]);
export const postAgentMessageSchema = z
  .object({
    agent: agentMessageKeySchema,
    /** The same key never posts twice, such as `event:` and the message ID it is about. */
    key: z.string().trim().min(1).max(190),
    text: z.string().trim().min(1).max(600),
  })
  .strict();
export type PostAgentMessageInput = z.input<typeof postAgentMessageSchema>;
export type PostAgentMessageResult = { id: string; created: boolean };

export const agentLastRunSchema = z.object({
  startedAt: isoDateTimeSchema,
  /** Null while it is running, or when it stopped before finishing. */
  finishedAt: isoDateTimeSchema.nullable(),
  outcome: agentRunOutcomeSchema.nullable(),
  summary: z.string().nullable(),
});
export type AgentLastRun = z.infer<typeof agentLastRunSchema>;
