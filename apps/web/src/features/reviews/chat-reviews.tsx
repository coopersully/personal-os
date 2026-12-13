import { type AgentAccessDomain, agentAccessDomains } from "@personal-os/domain";
import { useIsMutating, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { workspaceIdentities } from "@/components/workspace-identity";
import { DecisionTab } from "@/features/agent-chat/composer";
import { hasReviewContent, ReviewFlow } from "./flow";

export function ChatReviews({ userId }: { userId: string }) {
  const [active, setActive] = useState<AgentAccessDomain>();
  const [params] = useSearchParams();
  const busy = useIsMutating({ mutationKey: ["workspace-decision", userId] }) > 0;
  const query = useQuery({
    queryKey: ["agent-access-work-items", "chat", userId],
    queryFn: () => api.listAgentAccessWorkItems({ limit: 10 }),
    refetchInterval: 60000,
  });
  if (params.has("review")) return null;
  const data = query.data;
  const domains = agentAccessDomains.filter((id) => {
    if (busy && id === active) return true;
    if (data?.unavailableDomains.includes(id)) return true;
    return (
      data?.summary.byDomain[id] &&
      (data.nextCursor || data.items.some((item) => item.domain === id && hasReviewContent(item)))
    );
  });
  if (!domains.length && !query.isError) return null;
  return (
    <>
      <div className="chat-decision-tabs">
        {domains.map((id) => {
          const count = data?.summary.byDomain[id];
          return (
            <DecisionTab
              key={id}
              disabled={busy}
              expanded={id === active}
              onClick={() => setActive(id === active ? undefined : id)}
            >
              {workspaceIdentities[id].label} ·{" "}
              {data?.unavailableDomains.includes(id)
                ? "Check reviews"
                : count === 1
                  ? "1 decision"
                  : `${count} decisions`}
            </DecisionTab>
          );
        })}
        {query.isError && (
          <Button variant="ghost" onClick={() => void query.refetch()}>
            Retry reviews
          </Button>
        )}
      </div>
      {active && domains.includes(active) && (
        <ReviewFlow
          key={active}
          userId={userId}
          workspace={active}
          initialId="open"
          inline
          onClose={() => setActive(undefined)}
        />
      )}
    </>
  );
}
