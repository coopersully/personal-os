import type { AccessScope } from "./auth.js";
import type {
  AutomationHostSurface,
  AutomationHostTrigger,
} from "./automation-host-continuation.js";

/**
 * One registry of nohmi's agents: one upkeep agent per workspace plus the coordinator.
 * Each workspace owns what its agent does; this registry only says which agents exist, what each
 * owns, and which scope set identifies its automation host. See docs/specs/workspace-agents.md.
 */

export const workspaceAgentKeys = [
  "finances",
  "mail",
  "tasks",
  "calendar",
  "notes",
  "coordinator",
] as const;
export type WorkspaceAgentKey = (typeof workspaceAgentKeys)[number];

/** How a host's granted scopes are matched to an agent. */
type HostScopeRule =
  /** The host's scopes include this one scope (Finance's original rule). */
  | { readonly kind: "includes"; readonly scope: AccessScope }
  /** The host's scopes are exactly this set, in any order. */
  | { readonly kind: "exact"; readonly scopes: readonly AccessScope[] };

type HostTriggerKind = AutomationHostTrigger["type"];

export type WorkspaceAgentDefinition = {
  readonly key: WorkspaceAgentKey;
  /** The one name the agent speaks as in its channel. Lowercase per brand rules. */
  readonly name: string;
  /** What this agent alone owns. Other agents read these records but never write them. */
  readonly owns: readonly string[];
  /**
   * How an automation host is recognized as this agent, and which triggers it may use.
   * Null until the agent's registration slice lands; such an agent cannot hold a schedule yet.
   */
  readonly host: {
    readonly scopes: HostScopeRule;
    readonly triggers: readonly HostTriggerKind[];
  } | null;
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

/**
 * The Calendar agent owns fixed-time events and every time clash. It reads Mail for agreed or
 * given times and Tasks and Reminders for times they hold, and writes only Calendar.
 */
export const calendarHostScopes = [
  "calendar:read",
  "calendar:write",
  "mail:read",
  "tasks:read",
  "reminders:read",
] as const;

/**
 * The Tasks agent owns to-dos and deadlines. It reads Mail, Calendar and Reminders for things to
 * do and for evidence a task is done, and writes only Tasks. A Mail decision may offer
 * a task or reminder, which only the person’s yes creates.
 */
export const tasksHostScopes = [
  "tasks:read",
  "tasks:write",
  "mail:read",
  "calendar:read",
  "reminders:read",
] as const;

/**
 * The Notes agent tidies pages through its own tools: names, links and empty fields with Undo, and
 * questions before pages move or combine. It reads nothing but Notes.
 */
export const notesHostScopes = ["notes:read", "notes:write"] as const;

const mailScopeRule = { kind: "exact", scopes: managedMailHostScopes } as const;
const calendarScopeRule = { kind: "exact", scopes: calendarHostScopes } as const;
const tasksScopeRule = { kind: "exact", scopes: tasksHostScopes } as const;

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
      scopes: mailScopeRule,
      triggers: ["recurring", "scheduled"],
    },
  },
  tasks: {
    key: "tasks",
    name: "tasks",
    owns: ["to-dos and deadlines found anywhere", "closing out tasks that evidence shows are done"],
    host: {
      scopes: tasksScopeRule,
      triggers: ["recurring", "scheduled"],
    },
  },
  calendar: {
    key: "calendar",
    name: "calendar",
    owns: [
      "events at a time that was agreed or given",
      "every time conflict between events, task slots and dates in Mail",
    ],
    host: {
      scopes: calendarScopeRule,
      triggers: ["recurring", "scheduled"],
    },
  },
  notes: {
    key: "notes",
    name: "notes",
    owns: ["names, links and empty fields of the person's pages", "which pages belong together"],
    host: {
      scopes: { kind: "exact", scopes: notesHostScopes },
      triggers: ["recurring", "scheduled"],
    },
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
  scopes: { kind: "exact", scopes: textingAgentScopes },
  trigger: "event",
  surface: "claude_code_routine",
} as const;

function matchesScopes(rule: HostScopeRule, scopes: readonly string[]) {
  if (rule.kind === "includes") return scopes.includes(rule.scope);
  return scopes.length === rule.scopes.length && rule.scopes.every((s) => scopes.includes(s));
}

export function isCoordinatorHostScopeSet(scopes: readonly string[]) {
  return matchesScopes({ kind: "exact", scopes: coordinatorHostScopes }, scopes);
}

/** A broader connection can host the coordinator too; which agent a run is comes from its schedule. */
export function holdsCoordinatorScopes(scopes: ReadonlySet<string>) {
  return coordinatorHostScopes.every((scope) => scopes.has(scope));
}

export function isCalendarHostScopeSet(scopes: readonly string[]) {
  return matchesScopes(calendarScopeRule, scopes);
}

export function isTasksHostScopeSet(scopes: readonly string[]) {
  return matchesScopes(tasksScopeRule, scopes);
}

export function isManagedMailHostScopeSet(scopes: readonly string[]) {
  return matchesScopes(mailScopeRule, scopes);
}

/**
 * An exact grant nohmi hands one scheduled agent for its own tools. Such an agent works through
 * those, so it never gets the wider changes an agent the person is directing can make. The Mail
 * agent's grant is left out: it is the same as any app the person gave Mail to.
 */
export function isScheduledAgentScopeSet(scopes: readonly string[]) {
  return (
    isCoordinatorHostScopeSet(scopes) ||
    isCalendarHostScopeSet(scopes) ||
    isTasksHostScopeSet(scopes)
  );
}

export function isTextingRoutineScopeSet(scopes: readonly string[]) {
  return matchesScopes(textingRoutineHost.scopes, scopes);
}

export type AutomationHostOwner = WorkspaceAgentKey | "texting";

/**
 * Classify scopes after the schedule schema validates the surface/trigger pair and removes
 * duplicate scopes. This does not validate a schedule or authorize any action.
 * Agents are checked in registry order, so a host holding `finances:maintain` stays Finance's.
 * Returns null when no agent accepts this combination.
 */
export function automationHostOwner(host: {
  effectiveScopes: readonly string[];
  trigger: { type: HostTriggerKind };
  hostSurface: AutomationHostSurface;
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
    host.trigger.type === textingRoutineHost.trigger &&
    isTextingRoutineScopeSet(host.effectiveScopes)
  ) {
    return "texting";
  }
  return null;
}
