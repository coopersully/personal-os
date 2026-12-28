/** Trusted snapshot for one viewer. Missing links are unknown, an empty array is verified. */
export type DependencyTask = {
  ownerId: string;
  projectId: string | null;
  access: "edit" | "read" | "none";
  state: "open" | "completed" | "cancelled" | "deleted";
  prerequisites: readonly string[] | null;
  /**
   * Project-wide sequence of the last change to this task's state, access or prerequisite
   * set (including removal). Independent per-task revision counters cannot be compared.
   */
  changeRevision: number;
};

export type DependencySnapshot = {
  viewerId: string;
  ownerId: string;
  projectId: string;
  tasks: ReadonlyMap<string, DependencyTask>;
};

type Readiness = { state: "ready" | "blocked"; revision: number };
type Evaluation =
  | (Readiness & { firstActionableTaskId: string })
  | { state: "unknown"; reason: "unavailable" | "cycle" };

const unavailable = { state: "unknown", reason: "unavailable" } as const;

/**
 * Walk only the requested closure. A completed intermediate step cannot hide a reopened
 * predecessor. Finish each node once, even when several paths share it.
 */
function inspectDependencies(
  snapshot: DependencySnapshot,
  taskId: string,
  proposedPrerequisite?: string,
): Evaluation {
  const root = snapshot.tasks.get(taskId);
  if (root?.state !== "open") return unavailable;
  if (
    proposedPrerequisite !== undefined &&
    (root.access !== "edit" || snapshot.tasks.get(proposedPrerequisite)?.access !== "edit")
  )
    return unavailable;

  const stack = [{ id: taskId, exiting: false }];
  const visiting = new Set<string>();
  const unfinished = new Map<string, boolean>();
  let first: string | undefined;
  let revision = 0;
  while (stack.length) {
    const frame = stack.pop();
    if (!frame || unfinished.has(frame.id)) continue;
    const { id, exiting } = frame;
    const task = snapshot.tasks.get(id);
    if (
      !task ||
      (task.access !== "edit" && !(task.access === "read" && task.state === "completed")) ||
      !task.projectId ||
      task.projectId !== snapshot.projectId ||
      task.ownerId !== snapshot.ownerId ||
      !task.prerequisites ||
      (task.state !== "open" && task.state !== "completed") ||
      !Number.isSafeInteger(task.changeRevision) ||
      task.changeRevision < 1
    )
      return unavailable;

    const links =
      id === taskId && proposedPrerequisite !== undefined
        ? [...task.prerequisites, proposedPrerequisite]
        : task.prerequisites;
    if (!exiting) {
      if (visiting.has(id)) return { state: "unknown", reason: "cycle" };
      visiting.add(id);
      stack.push({ id, exiting: true });
      for (const link of links) stack.push({ id: link, exiting: false });
      continue;
    }

    visiting.delete(id);
    revision = Math.max(revision, task.changeRevision);
    const waiting = links.some((link) => unfinished.get(link));
    unfinished.set(id, waiting || task.state === "open");
    // Stable ID order is independent of query order and the order of completions.
    if (!waiting && task.state === "open" && (first === undefined || id < first)) first = id;
  }
  if (first === undefined) return unavailable;
  return { state: first === taskId ? "ready" : "blocked", revision, firstActionableTaskId: first };
}

export function evaluateTaskDependencies(snapshot: DependencySnapshot, taskId: string): Evaluation {
  return inspectDependencies(snapshot, taskId);
}

/** Preview only. A proposed link has no committed revision to pass to C9. */
export function checkTaskDependencyLink(
  snapshot: DependencySnapshot,
  taskId: string,
  prerequisiteId: string,
): "allowed" | "unavailable" | "cycle" {
  const result = inspectDependencies(snapshot, taskId, prerequisiteId);
  return result.state === "unknown" ? result.reason : "allowed";
}

/** C9 TaskReadiness fixture. Missing results are ineligible. No fixture can acquire reserve locks. */
export function fixtureTaskReadiness(snapshot: DependencySnapshot) {
  return async (
    _reader: unknown,
    userId: string,
    taskIds: readonly string[],
    mode: "read" | "reserve",
  ): Promise<ReadonlyMap<string, Readiness>> => {
    const checks = new Map<string, Readiness>();
    if (userId !== snapshot.viewerId || mode !== "read") return checks;
    for (const id of new Set(taskIds)) {
      const result = evaluateTaskDependencies(snapshot, id);
      if (result.state !== "unknown")
        checks.set(id, { state: result.state, revision: result.revision });
    }
    return checks;
  };
}
