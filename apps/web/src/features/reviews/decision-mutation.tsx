import type { AgentAccessDomain } from "@personal-os/domain";
import { type QueryClient, useIsMutating, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { FeedbackMutationScope } from "@/lib/use-feedback-mutation";

export function decisionMutationKey(userId: string, workspace: AgentAccessDomain, itemId: string) {
  return ["workspace-decision", userId, workspace, itemId] as const;
}
export function DecisionMutationScope({
  userId,
  workspace,
  itemId,
  children,
}: {
  userId: string;
  workspace: AgentAccessDomain;
  itemId: string;
  children: (pending: boolean) => ReactNode;
}) {
  const key = decisionMutationKey(userId, workspace, itemId);
  const client = useQueryClient();
  const filter = { mutationKey: key, exact: true };
  const pending = useIsMutating(filter) > 0;
  const scope = { mutationKey: key, isPending: () => client.isMutating(filter) > 0 };
  return (
    <FeedbackMutationScope.Provider value={scope}>
      {children(pending)}
    </FeedbackMutationScope.Provider>
  );
}

export function invalidateDecision(client: QueryClient, workspace: AgentAccessDomain) {
  return client.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey[0];
      return (
        typeof key === "string" &&
        (key === "agent-access-work-items" ||
          key === "assistant-setup-status" ||
          key === "domain-profile" ||
          key === "review-attention" ||
          key === "review-mail-question" ||
          key === "review-finance-legacy" ||
          key.startsWith(
            workspace === "finances"
              ? "finance-"
              : workspace === "tasks"
                ? "task"
                : workspace === "calendar"
                  ? "calendar"
                  : "mail",
          ) ||
          (workspace === "calendar" && key === "events"))
      );
    },
  });
}
