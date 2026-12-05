import {
  isTaskQueryKeyInScope,
  sameTaskQueryScope,
  type TaskCachePlan,
  type TaskQueryScope,
  taskQueryScope,
} from "@personal-os/client-features/tasks";
import type { User } from "@personal-os/domain";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { api } from "../../api";
import { currentApiOrigin } from "../../api-origin";

const meKey = ["me"] as const;

/** Scope derived from the confirmed signed-in user, read at call time. */
export function readTaskQueryScope(queryClient: QueryClient): TaskQueryScope | null {
  return taskQueryScope({
    accountId: queryClient.getQueryData<User>(meKey)?.id,
    origin: currentApiOrigin(),
  });
}

/** The account/server scope for shared task reads, plus a live check for late responses. */
export function useTaskQueryScope() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: meKey, queryFn: api.getMe });
  const scope = taskQueryScope({ accountId: me.data?.id, origin: currentApiOrigin() });
  const currentScope = useCallback(() => readTaskQueryScope(queryClient), [queryClient]);
  return { scope, currentScope };
}

/** Applies a shared completion cache plan with this renderer's QueryClient. */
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

/**
 * Drops the previous account's or server's shared task reads once the scope changes, so a
 * late response or cached record from account A never renders for account B.
 */
export function useDiscardReplacedTaskScope(scope: TaskQueryScope | null) {
  const queryClient = useQueryClient();
  const previous = useRef(scope);
  useEffect(() => {
    const replaced = previous.current;
    previous.current = scope;
    if (replaced && !sameTaskQueryScope(replaced, scope))
      void discardTaskScope(queryClient, replaced);
  }, [queryClient, scope]);
}
