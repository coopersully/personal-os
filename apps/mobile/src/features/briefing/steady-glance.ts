import type { TodayGlance } from "@personal-os/domain";

/** The workspaces whose choices Today reads from the glance. */
const asks = ["tasks", "calendar"] as const;

/**
 * A read that couldn't reach a workspace knows nothing about its choices. Those already here stay
 * until a read that did reach it says otherwise, so one slow minute never empties the stack.
 */
export function steadyGlance(previous: TodayGlance | undefined, next: TodayGlance): TodayGlance {
  if (!previous?.agentConnected) return next;
  const unread = asks.filter((workspace) =>
    next.sources.some((source) => source.workspace === workspace && source.coverage === "failed"),
  );
  const have = next.decisions ?? [];
  const kept = (previous.decisions ?? []).filter(
    (item) =>
      unread.some((workspace) => workspace === item.workspace) &&
      !have.some(({ id }) => id === item.id),
  );
  return kept.length ? { ...next, agentConnected: true, decisions: [...have, ...kept] } : next;
}
