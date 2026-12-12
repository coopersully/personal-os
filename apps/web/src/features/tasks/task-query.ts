import { applyScopedCachePlan } from "@personal-os/client-features/query";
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
import { appClientSession } from "../../lib/query-client";

const meKey = ["me"] as const;

/**
 * Scope derived from the confirmed signed-in user, read at call time. An app client
 * answers from its shared session, so a rejected or replaced session reads as null.
 */
export function readTaskQueryScope(queryClient: QueryClient): TaskQueryScope | null {
  const session = appClientSession(queryClient);
  if (session) return session.current();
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
  // A sign-out and sign-in to the same account must also retire old callbacks.
  const session = appClientSession(queryClient);
  const generation = session?.generation();
  const currentScope = useCallback(
    () => (session?.generation() === generation ? readTaskQueryScope(queryClient) : null),
    [generation, queryClient, session],
  );
  const isCurrent = () => sameTaskQueryScope(scope, currentScope());
  return { scope, currentScope, isCurrent, generation };
}

/**
 * Applies a shared completion cache plan with this renderer's QueryClient. With a `guard`, a
 * plan acknowledged after logout, account replacement or a server change is dropped
 * instead of written into the session that is current now. Returns whether it applied.
 */
export async function applyTaskCachePlan(
  queryClient: QueryClient,
  plan: TaskCachePlan,
  guard?: { scope: TaskQueryScope; currentScope: () => TaskQueryScope | null },
) {
  if (guard) {
    const set = plan.set ? { queryKey: plan.set.queryKey, data: plan.set.task } : null;
    return applyScopedCachePlan(queryClient, { ...plan, set }, guard);
  }
  if (plan.set) queryClient.setQueryData(plan.set.queryKey, plan.set.task);
  for (const queryKey of plan.remove) queryClient.removeQueries({ queryKey, exact: true });
  await Promise.all(plan.invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  return true;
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
