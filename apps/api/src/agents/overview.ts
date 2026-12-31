import {
  type AccountSetupWorkspace,
  type AgentOverviewAgent,
  type AgentRun,
  hasFullAccess,
  isRoutineActivity,
  type WorkspaceAgentKey,
  workspaceAgentKeys,
} from "@personal-os/domain";

/** One load of an agent's instructions, which starts every run. */
export type AgentLoad = { id: string; agent: WorkspaceAgentKey; at: Date };
export type AgentMaintenanceRun = {
  id: string;
  agent: WorkspaceAgentKey;
  at: Date;
  failed: boolean;
};
export type AgentActivity = {
  action: string;
  at: Date;
  /** Agents registered on the connection that acted. Null for nohmi's own upkeep steps. */
  connectionAgents: readonly WorkspaceAgentKey[] | null;
};

/** Upkeep starts soon after the load that asked for it. Later work belongs to a run of its own. */
const sameRunMs = 60 * 60_000;
const actionOwners: ReadonlyArray<[RegExp, WorkspaceAgentKey]> = [
  [/^financ/, "finances"],
  [/^mail/, "mail"],
  [/^task/, "tasks"],
  [/^calendar/, "calendar"],
  [/^note/, "notes"],
  [/^(today|coordinator|week_plan)/, "coordinator"],
];

/** An account sees its own workspaces' agents; the coordinator and Notes need all of them. */
export const visibleAgents = (workspaces: readonly AccountSetupWorkspace[]) =>
  workspaceAgentKeys.filter((agent) =>
    agent === "coordinator" || agent === "notes"
      ? hasFullAccess(workspaces)
      : workspaces.includes(agent),
  );

const ownerOf = (action: string) => actionOwners.find(([pattern]) => pattern.test(action))?.[1];

function agentFor(activity: AgentActivity) {
  const owner = ownerOf(activity.action);
  const connected = activity.connectionAgents;
  if (!connected) return owner;
  // Several agents can share a connection with ordinary chats, so only the owner is credited there.
  if (connected.length > 1) return owner && connected.includes(owner) ? owner : undefined;
  return connected[0];
}

/** Turns saved history into runs. A change counts toward the run of that agent it follows. */
export function summarizeAgentRuns(input: {
  /** Nothing about any other agent, or done in another workspace, is counted. */
  visible: readonly WorkspaceAgentKey[];
  loads: readonly AgentLoad[];
  maintenance: readonly AgentMaintenanceRun[];
  activity: readonly AgentActivity[];
}) {
  const seen = new Set(input.visible);
  const runs = input.loads
    .filter(({ agent }) => seen.has(agent))
    .map((load) => ({ ...load, changes: 0, failed: false }));
  const latest = (agent: WorkspaceAgentKey, at: Date) =>
    runs
      .filter((run) => run.agent === agent && run.at <= at)
      .reduce<(typeof runs)[number] | undefined>(
        (last, run) => (last && last.at >= run.at ? last : run),
        undefined,
      );
  for (const work of input.maintenance) {
    if (!seen.has(work.agent)) continue;
    const load = latest(work.agent, work.at);
    if (load && work.at.getTime() - load.at.getTime() <= sameRunMs) load.failed ||= work.failed;
    else
      runs.push({ id: work.id, agent: work.agent, at: work.at, changes: 0, failed: work.failed });
  }
  const changes = new Map<WorkspaceAgentKey, Map<string, number>>();
  for (const event of input.activity) {
    if (isRoutineActivity(event.action)) continue;
    const agent = agentFor(event);
    if (!agent || !seen.has(agent)) continue;
    // A limited account learns nothing from an agent's work outside its own workspaces.
    if (seen.size < workspaceAgentKeys.length && ownerOf(event.action) !== agent) continue;
    const run = latest(agent, event.at);
    if (run) run.changes += 1;
    const counts = changes.get(agent) ?? new Map<string, number>();
    changes.set(agent, counts.set(event.action, (counts.get(event.action) ?? 0) + 1));
  }
  return {
    runs: runs
      .toSorted((a, b) => a.at.getTime() - b.at.getTime())
      .map((run): AgentRun => ({ ...run, at: run.at.toISOString() })),
    changes: Object.fromEntries(
      workspaceAgentKeys.map((agent) => [
        agent,
        [...(changes.get(agent) ?? [])]
          .map(([action, count]) => ({ action, count }))
          .sort((a, b) => b.count - a.count || a.action.localeCompare(b.action)),
      ]),
    ) as Record<WorkspaceAgentKey, AgentOverviewAgent["changes"]>,
  };
}
