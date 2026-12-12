/**
 * One registry of nohmi's agents: one hourly upkeep agent per workspace plus the coordinator.
 * Each workspace owns what its agent does; this registry only says which agents exist, what each
 * owns, and which scope set identifies its automation host. See docs/specs/workspace-agents.md.
 */

export const workspaceAgentKeys = ["finances", "mail", "tasks", "calendar", "coordinator"] as const;
export type WorkspaceAgentKey = (typeof workspaceAgentKeys)[number];

/** How a host's granted scopes are matched to an agent. */
type HostScopeRule =
  /** The host's scopes include this one scope (Finance's original rule). */
  | { kind: "includes"; scope: string }
  /** The host's scopes are exactly this set, in any order. */
  | { kind: "exact"; scopes: readonly string[] };

type HostTriggerKind = "recurring" | "scheduled" | "event";

export type WorkspaceAgentDefinition = {
  key: WorkspaceAgentKey;
  /** The one name the agent speaks as in its channel. Lowercase per brand rules. */
  name: string;
  /** What this agent alone owns. Other agents read these records but never write them. */
  owns: readonly string[];
  /**
   * How an automation host is recognized as this agent, and which triggers it may use.
   * Null until the agent's registration slice lands; such an agent cannot hold a schedule yet.
   */
  host: { scopes: HostScopeRule; triggers: readonly HostTriggerKind[] } | null;
};

export const managedMailHostScopes = ["mail:read", "mail:write"] as const;
export const textingAgentScopes = ["texting:read", "texting:write", "texting:execute"] as const;
/**
 * The coordinator ranks Today, keeps the decision stack and passes requests to workspace agents.
 * It reads every workspace but writes only Today and specialist requests.
 */
export const coordinatorHostScopes = [
  "today:read",
  "today:delegate",
  "today:publish",
  "automations:read",
  "mail:read",
  "tasks:read",
  "reminders:read",
  "calendar:read",
  "finances:read",
] as const;

export const workspaceAgents: Readonly<Record<WorkspaceAgentKey, WorkspaceAgentDefinition>> = {
  finances: {
    key: "finances",
    name: "finances",
    owns: ["bills, receipts, charges and missing accounts", "budgets and money questions"],
    host: {
      scopes: { kind: "includes", scope: "finances:maintain" },
      triggers: ["recurring", "scheduled", "event"],
    },
  },
  mail: {
    key: "mail",
    name: "mail",
    owns: ["what to answer, file or archive", "the person's inbox goal"],
    host: {
      scopes: { kind: "exact", scopes: managedMailHostScopes },
      triggers: ["recurring", "scheduled"],
    },
  },
  tasks: {
    key: "tasks",
    name: "tasks",
    owns: ["to-dos and deadlines found anywhere", "closing out tasks that evidence shows are done"],
    host: null,
  },
  calendar: {
    key: "calendar",
    name: "calendar",
    owns: [
      "events at a time that was agreed or given",
      "every time conflict between events, task slots and dates in Mail",
    ],
    host: null,
  },
  coordinator: {
    key: "coordinator",
    name: "nohmi",
    owns: ["Today's ranking and decision stack", "anything no workspace agent owns"],
    host: {
      scopes: { kind: "exact", scopes: coordinatorHostScopes },
      triggers: ["recurring", "scheduled"],
    },
  },
};

/**
 * The event-driven texting reply routine predates per-workspace agents. It keeps its own
 * recognition rule until the coordinator takes over the main chat.
 */
const textingRoutineHost = {
  scopes: { kind: "exact", scopes: textingAgentScopes } as HostScopeRule,
  triggers: ["event"] as const,
  surface: "claude_code_routine" as const,
};

function matchesScopes(rule: HostScopeRule, scopes: readonly string[]) {
  if (rule.kind === "includes") return scopes.includes(rule.scope);
  return scopes.length === rule.scopes.length && rule.scopes.every((s) => scopes.includes(s));
}

export function isCoordinatorHostScopeSet(scopes: readonly string[]) {
  return matchesScopes({ kind: "exact", scopes: coordinatorHostScopes }, scopes);
}

export function isManagedMailHostScopeSet(scopes: readonly string[]) {
  return matchesScopes({ kind: "exact", scopes: managedMailHostScopes }, scopes);
}

export function isTextingRoutineScopeSet(scopes: readonly string[]) {
  return matchesScopes(textingRoutineHost.scopes, scopes);
}

export type AutomationHostOwner = WorkspaceAgentKey | "texting";

/**
 * Which agent an automation host belongs to, from its granted scopes, trigger and surface.
 * Agents are checked in registry order, so a host holding `finances:maintain` stays Finance's.
 * Returns null when no agent accepts this combination.
 */
export function automationHostOwner(host: {
  effectiveScopes: readonly string[];
  trigger: { type: HostTriggerKind };
  hostSurface: string;
}): AutomationHostOwner | null {
  for (const key of workspaceAgentKeys) {
    const rule = workspaceAgents[key].host;
    if (
      rule?.triggers.includes(host.trigger.type) &&
      matchesScopes(rule.scopes, host.effectiveScopes)
    ) {
      return key;
    }
  }
  if (
    host.hostSurface === textingRoutineHost.surface &&
    textingRoutineHost.triggers.includes(host.trigger.type as "event") &&
    matchesScopes(textingRoutineHost.scopes, host.effectiveScopes)
  ) {
    return "texting";
  }
  return null;
}
