import { readInScope, scopedQueryKey } from "@personal-os/client-features/query";
import { api } from "@/api";
import { useTaskQueryScope } from "@/features/tasks/task-query";

/** The briefing, app bar and Retry share one account-owned read. */
export function useTodayGlanceQuery() {
  const { scope, currentScope } = useTaskQueryScope();
  return {
    enabled: !!scope,
    queryKey: scopedQueryKey("today-glance", "briefing", scope),
    queryFn: () => {
      if (!scope) throw new Error("Sign in to read Today.");
      return readInScope({ scope, currentScope, read: () => api.getTodayGlance() });
    },
    refetchInterval: 60_000,
  };
}
