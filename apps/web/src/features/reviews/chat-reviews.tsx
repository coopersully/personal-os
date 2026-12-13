import { type AgentAccessDomain, agentAccessDomains } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/api";
import { ChevronDownIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ReviewFlow } from "./flow";

export function ChatReviews({ userId, workspace }: { userId: string; workspace: string }) {
  const domain = agentAccessDomains.find((id) => id === workspace);
  const [active, setActive] = useState<AgentAccessDomain>();
  const [params] = useSearchParams();
  const query = useQuery({
    queryKey: ["agent-access-work-items", "chat", userId, workspace],
    queryFn: () => api.listAgentAccessWorkItems({ ...(domain ? { domain } : {}), limit: 10 }),
    refetchInterval: 60000,
  });
  if (params.has("review")) return null;
  if (active)
    return (
      <ReviewFlow
        userId={userId}
        workspace={active}
        initialId="open"
        inline
        onClose={() => setActive(undefined)}
      />
    );
  return (
    <div className="chat-reviews">
      {(domain ? [domain] : agentAccessDomains).map((id) => {
        const count = query.data?.summary.byDomain[id];
        const unavailable = query.data?.unavailableDomains.includes(id);
        if (!count && !unavailable) return null;
        return (
          <Button
            key={id}
            variant="ghost"
            size="sm"
            className="chat-decision-toggle w-full justify-between"
            onClick={() => setActive(id)}
          >
            {id[0]?.toUpperCase()}
            {id.slice(1)} ·{" "}
            {unavailable ? "Check reviews" : count === 1 ? "1 decision" : `${count} decisions`}
            <ChevronDownIcon aria-hidden />
          </Button>
        );
      })}
      {query.isError && (
        <Button variant="ghost" onClick={() => void query.refetch()}>
          Retry reviews
        </Button>
      )}
    </div>
  );
}
