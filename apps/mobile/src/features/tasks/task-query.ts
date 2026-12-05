import {
  isTaskQueryKeyInScope,
  type TaskCachePlan,
  type TaskQueryScope,
  taskQueryScope,
} from "@personal-os/client-features/tasks";
import type { QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { useAuth } from "../auth/context";
import { mobileApiOrigin } from "../auth/origin";

/** The signed-in account and API server for shared task reads, plus a live check. */
export function useTaskQueryScope() {
  const { state } = useAuth();
  const scope = taskQueryScope({
    accountId: state.status === "signedIn" ? state.user.id : null,
    origin: mobileApiOrigin,
  });
  // A late response compares against the newest render's identity, not its own closure.
  const latest = useRef(scope);
  latest.current = scope;
  const currentScope = useCallback(() => latest.current, []);
  return { scope, currentScope };
}

/** Applies a shared completion cache plan with the Expo QueryClient. */
export async function applyTaskCachePlan(queryClient: QueryClient, plan: TaskCachePlan) {
  if (plan.set) queryClient.setQueryData(plan.set.queryKey, plan.set.task);
  for (const queryKey of plan.remove) queryClient.removeQueries({ queryKey, exact: true });
  await Promise.all(plan.invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/** Cancels and drops every shared task read of a replaced account or server. */
export async function discardTaskScope(queryClient: QueryClient, scope: TaskQueryScope) {
  const predicate = ({ queryKey }: { queryKey: readonly unknown[] }) =>
    isTaskQueryKeyInScope(queryKey, scope);
  await queryClient.cancelQueries({ predicate });
  queryClient.removeQueries({ predicate });
}
