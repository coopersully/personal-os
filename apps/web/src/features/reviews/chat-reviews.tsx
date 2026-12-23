import type { AgentAccessWorkItem, AgentAccessWorkItemPage } from "@personal-os/domain";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/api";
import { ActionButton as Button } from "@/components/action-button";
import { ChevronRightIcon } from "@/components/icons";
import { workspaceIdentities } from "@/components/workspace-identity";
import { DecisionTab } from "@/features/agent-chat/composer";
import { useWorkspaceAccess } from "@/navigation/access";
import { ChatDecisionCard, type ScheduleChoice } from "./chat-decision-card";
import { DecisionMutationScope, invalidateDecision } from "./decision-mutation";

function usable(item: AgentAccessWorkItem) {
  return (
    item.domain &&
    (item.title.trim() || item.summary.trim() || item.preview?.some((field) => field.value.trim()))
  );
}

export function ChatReviews({ userId }: { userId: string }) {
  const access = useWorkspaceAccess();
  const [params] = useSearchParams();
  const [expanded, setExpanded] = useState(false);
  const busy = useIsMutating({ mutationKey: ["workspace-decision", userId] }) > 0;
  const client = useQueryClient();
  const first = useQuery({
    queryKey: ["agent-access-work-items", "chat", userId],
    queryFn: () => api.listAgentAccessWorkItems({ limit: 10 }),
    staleTime: 30000,
    refetchInterval: expanded ? false : 60000,
    refetchOnWindowFocus: !expanded,
    enabled: !params.has("review"),
  });
  // Schedule proposals are separate from workspace review projections. Read
  // the same bounded yes/no cards as the phone without gating the review tab.
  const glance = useQuery({
    queryKey: ["today", userId, "glance"],
    queryFn: () => api.getTodayGlance(),
    staleTime: 30000,
    refetchInterval: expanded ? false : 60000,
    refetchOnWindowFocus: !expanded,
    retry: false,
    enabled: access.full && !params.has("review"),
  });
  if (params.has("review")) return null;
  const schedule: ScheduleChoice[] = [];
  if (glance.data?.agentConnected && !glance.isError) {
    for (const entry of glance.data.needsYou) {
      if (
        entry.action !== "yes_no" ||
        entry.kind !== "decision" ||
        !entry.title.trim() ||
        !entry.context?.trim() ||
        (entry.workspace !== "calendar" && entry.workspace !== "tasks")
      )
        continue;
      schedule.push({
        id: entry.id,
        recordId: entry.recordId,
        revision: entry.decisionRevision,
        domain: entry.workspace,
        kind: "decision",
        title: entry.title,
        summary: [entry.context, entry.reason].filter(Boolean).join(" · "),
      });
    }
  }
  const reload = async () => {
    await client.invalidateQueries({ queryKey: ["agent-access-work-items"] });
  };
  if (first.isError)
    return (
      <Button variant="ghost" disabled={first.isFetching} onClick={() => void first.refetch()}>
        Retry reviews
      </Button>
    );
  if (!first.data) return null;
  return (
    <DecisionPage
      key={`${userId}:${first.dataUpdatedAt}`}
      schedule={schedule}
      first={first.data}
      userId={userId}
      busy={busy}
      expanded={expanded}
      toggle={() => setExpanded(!expanded)}
      reload={reload}
    />
  );
}

// Keep only the displayed page and one lookahead. A new authoritative read
// starts a fresh pass, never a replay of every cursor visited before a write.
function DecisionPage({
  first,
  schedule,
  userId,
  busy,
  expanded,
  toggle,
  reload,
}: {
  first: AgentAccessWorkItemPage;
  schedule: ScheduleChoice[];
  userId: string;
  busy: boolean;
  expanded: boolean;
  toggle: () => void;
  reload: () => Promise<void>;
}) {
  const client = useQueryClient();
  const [page, setPage] = useState(first);
  const [index, setIndex] = useState(0);
  const rows = [...page.items.filter(usable), ...(page === first ? schedule : [])];
  const item = rows[index] ?? rows[0];
  const cursor = page.nextCursor;
  const next = useQuery({
    queryKey: ["chat-review-page", userId, first.snapshotAt, cursor],
    queryFn: () => api.listAgentAccessWorkItems({ limit: 10, ...(cursor ? { cursor } : {}) }),
    enabled: expanded && !!cursor && rows.length - index <= 2,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
  const pending = index + 1 >= rows.length && !!cursor && !next.data;
  const partial = first.unavailableDomains.length > 0 || page.unavailableDomains.length > 0;
  const count = (first.filteredTotal ?? first.items.filter(usable).length) + schedule.length;
  function advance() {
    if (index + 1 < rows.length) setIndex(index + 1);
    else if (!cursor || next.data) {
      setPage(next.data ?? first);
      setIndex(0);
    }
  }
  if (!item?.domain && !partial && !cursor && page === first) return null;
  const domain = item?.domain;
  const label = domain ? workspaceIdentities[domain].label : "Reviews";
  const tab = partial
    ? "Check reviews"
    : count === 1
      ? `${label} · 1 decision`
      : `${count} decisions`;
  return (
    <>
      <div className="chat-tab-row">
        <DecisionTab expanded={expanded} disabled={busy} onClick={toggle}>
          {tab}
        </DecisionTab>
        {expanded && ((pending && next.isError) || (!domain && partial)) ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void reload()}>
            Refresh
          </Button>
        ) : (
          expanded &&
          (count > 1 || cursor) && (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Next decision"
              disabled={pending || busy}
              onClick={advance}
            >
              <ChevronRightIcon aria-hidden />
            </Button>
          )
        )}
      </div>
      {expanded && item && domain && (
        <section className="chat-reviews" aria-label={`${label} decisions`}>
          <DecisionMutationScope
            key={
              item.kind === "decision"
                ? `${item.id}:${item.revision}:${item.summary}`
                : item.id + item.updatedAt
            }
            userId={userId}
            workspace={domain}
            itemId={item.id}
          >
            {(mutating) => (
              <ChatDecisionCard
                item={item}
                userId={userId}
                disabled={busy || mutating}
                onChanged={async () => {
                  await Promise.all([
                    invalidateDecision(client, domain),
                    client.invalidateQueries({ queryKey: ["today", userId, "glance"] }),
                  ]);
                }}
              />
            )}
          </DecisionMutationScope>
        </section>
      )}
    </>
  );
}
