import {
  type AgentOverviewAgent,
  type AgentRun,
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
  [/^(today|coordinator|week_plan)/, "coordinator"],
];

function agentFor(activity: AgentActivity) {
  const owner = actionOwners.find(([pattern]) => pattern.test(activity.action))?.[1];
  const connected = activity.connectionAgents;
  if (!connected) return owner;
  return connected.length > 1 && owner && connected.includes(owner) ? owner : connected[0];
}

/** Turns saved history into runs. A change counts toward the run of that agent it follows. */
export function summarizeAgentRuns(input: {
  loads: readonly AgentLoad[];
  maintenance: readonly AgentMaintenanceRun[];
  activity: readonly AgentActivity[];
}) {
  const runs = input.loads.map((load) => ({ ...load, changes: 0, failed: false }));
  const latest = (agent: WorkspaceAgentKey, at: Date) =>
    runs
      .filter((run) => run.agent === agent && run.at <= at)
      .reduce<(typeof runs)[number] | undefined>(
        (last, run) => (last && last.at >= run.at ? last : run),
        undefined,
      );
  for (const work of input.maintenance) {
    const load = latest(work.agent, work.at);
    if (load && work.at.getTime() - load.at.getTime() <= sameRunMs) load.failed ||= work.failed;
    else
      runs.push({ id: work.id, agent: work.agent, at: work.at, changes: 0, failed: work.failed });
  }
  const changes = new Map<WorkspaceAgentKey, Map<string, number>>();
  for (const event of input.activity) {
    if (isRoutineActivity(event.action)) continue;
    const agent = agentFor(event);
    if (!agent) continue;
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
