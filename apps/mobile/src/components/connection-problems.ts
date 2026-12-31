import type { ConnectionProblem, ConnectionProblemWorkspace } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useAuth } from "../features/auth/context";
import { useShown } from "../navigation/shown";

export const connectionProblemsKey = (owner: string | undefined, epoch?: number) =>
  ["connection-problems", owner, ...(epoch === undefined ? [] : [epoch])] as const;

const none: readonly ConnectionProblem[] = [];

/**
 * Every broken connection, or those one workspace is missing something from. The API decides what
 * counts as broken. `known` is false until it has answered, so a page can fall back to what it knows
 * itself.
 */
export function useConnectionProblems(workspace?: ConnectionProblemWorkspace, enabled = true) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const shown = useShown();
  const { data, refetch, isStale } = useQuery({
    queryKey: connectionProblemsKey(owner, session.epoch()),
    queryFn: () => session.api().listConnectionProblems(),
    enabled: enabled && !!owner,
    staleTime: 15_000,
    // While something is broken, the alert should leave soon after it is fixed.
    refetchInterval: ({ state: { data: problems } }) =>
      shown && (problems?.length ? 15_000 : 60_000),
    // Offline, the page already says so; a failed check is not news of its own.
    meta: { scopedReadFeedback: true },
  });
  const was = useRef(shown);
  useEffect(() => {
    // Coming back to a page that stayed mounted, perhaps from repairing the connection elsewhere.
    if (shown && !was.current && isStale && enabled && owner) void refetch();
    was.current = shown;
  }, [shown, isStale, refetch, enabled, owner]);
  const problems = data ?? none;
  return {
    known: data !== undefined,
    problems: workspace
      ? problems.filter((problem) => problem.workspaces.includes(workspace))
      : problems,
  };
}
