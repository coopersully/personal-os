import {
  applyFinanceDecision,
  applyMailDecision,
  applyScheduleDecision,
  composeWorkspaceDecisions,
  type DecisionOutcome,
  readFinanceDecisions,
  readMailDecisions,
  type WorkspaceDecision,
  workspaceDecisionKey,
} from "@personal-os/api-client/decisions";
import type { AgentAccessDomain, WorkspaceDecisionRef } from "@personal-os/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Ref, useContext, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { workspaceIdentities } from "@/components/workspace-identity";
import { WorkspaceSearch, workspaceSearchFromParams } from "@/components/workspace-search";
import { FeedbackMutationScope } from "@/lib/use-feedback-mutation";
import { DecisionMutationScope } from "./decision-mutation";
import type { ChatDecision } from "./decision-reply";
import { MailRuleActions } from "./review-actions";
import { SwipeDecisionCard } from "./swipe-decision-card";

/**
 * The manager decision queue reads the same domain-owned sources, in the same order, as the
 * Expo and iPhone queue (`composeWorkspaceDecisions`), so both clients show the same count and
 * first card. It never adds sample cards: a pending count only counts real decisions.
 */
type Decision = WorkspaceDecision & { domain: AgentAccessDomain; title: string; summary: string };
export function decisionsQueryKey(userId: string) {
  return ["workspace-decisions", userId] as const;
}
function timeLabel(value: string, zone: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short",
  }).format(new Date(value));
}
function money(amount: number, currency: string | null | undefined) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: currency || "USD",
  }).format(amount);
}
function present(card: WorkspaceDecision): Decision {
  const domain = card.workspace;
  if ("managed" in card)
    return { ...card, domain, title: card.managed.title, summary: card.managed.sourceSender };
  if ("schedule" in card)
    return {
      ...card,
      domain,
      title: `${card.workspace === "calendar" ? "Move" : "Schedule"} for ${timeLabel(card.schedule.scheduledAt, card.schedule.timezone)}?`,
      summary: `${card.schedule.title} · ${card.schedule.reason}`,
    };
  if ("rule" in card)
    return {
      ...card,
      domain,
      title: `Turn on ${card.rule.name}?`,
      summary: card.rule.description ?? "",
    };
  const transaction = card.review.transaction;
  return {
    ...card,
    domain,
    title: `Use ${card.review.category}?`,
    summary: `${transaction.merchant} · ${money(transaction.amount, transaction.currencyCode)}`,
  };
}
type Source<T> = { workspace: WorkspaceDecisionRef["workspace"]; read: () => Promise<T> };
async function settle<T>(source: Source<T>, unavailable: Set<AgentAccessDomain>) {
  try {
    return await source.read();
  } catch {
    unavailable.add(source.workspace);
    return undefined;
  }
}
async function readDecisions() {
  const unavailable = new Set<AgentAccessDomain>();
  // A failed deferral read would show hidden cards, so it fails the whole queue.
  const [deferrals, managed, finance, rules, calendar, tasks] = await Promise.all([
    api.listDecisionDeferrals(),
    api.getManagedMailState().then(
      (state) => state.decisions,
      // Hosts without the managed Mail route have no managed replies.
      (error: unknown) => {
        if ((error as { status?: number })?.status === 404) return [];
        unavailable.add("mail");
        return undefined;
      },
    ),
    settle({ workspace: "finances", read: () => readFinanceDecisions(api) }, unavailable),
    settle({ workspace: "mail", read: () => readMailDecisions(api) }, unavailable),
    settle(
      { workspace: "calendar", read: () => api.listScheduleProposals("calendar") },
      unavailable,
    ),
    settle({ workspace: "tasks", read: () => api.listScheduleProposals("tasks") }, unavailable),
  ]);
  return {
    date: deferrals.date,
    rows: composeWorkspaceDecisions({
      managed,
      finance,
      rules,
      calendar,
      tasks,
      deferred: deferrals.deferred,
    }).map(present),
    unavailable: [...unavailable],
  };
}
const outcomeCopy = {
  accept: { finances: "Category accepted", mail: "Rule enabled", schedule: "Schedule updated" },
} as const;

function DecisionCard({
  item,
  compact = false,
  onLater,
  replyRef,
  busy,
  onChanged,
}: {
  item: Decision;
  compact?: boolean;
  onLater: () => void;
  replyRef?: Ref<ChatDecision> | undefined;
  busy: boolean;
  onChanged: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const scope = useContext(FeedbackMutationScope);
  const answer = useMutation({
    ...(scope ? { mutationKey: scope.mutationKey } : {}),
    retry: false,
    mutationFn: async (side: "accept" | "decline"): Promise<DecisionOutcome> => {
      if ("review" in item) return applyFinanceDecision(api, item.review, side);
      if ("rule" in item) return applyMailDecision(api, item.rule, undefined, "decline");
      if ("schedule" in item) return applyScheduleDecision(api, item, side);
      return "stale";
    },
    onMutate: () => toast.loading("Saving decision…", { id: workspaceDecisionKey(item) }),
    onSettled: async (outcome, _error, side) => {
      const id = workspaceDecisionKey(item);
      if (outcome === "applied")
        toast.success(
          side === "decline"
            ? "Proposal declined"
            : "schedule" in item
              ? outcomeCopy.accept.schedule
              : outcomeCopy.accept[item.workspace === "mail" ? "mail" : "finances"],
          { id },
        );
      else if (outcome === "stale")
        toast.info("The decision changed. Check the latest proposal.", { id });
      else toast.error("Couldn’t confirm this decision. You can retry.", { id });
      await onChanged();
    },
  });
  const props = {
    decisionId: workspaceDecisionKey(item),
    replyRef,
    domain: item.domain,
    title: item.title,
    summary: item.summary,
    disabled: busy,
  };
  if (compact && ("managed" in item || "rule" in item))
    return (
      <SwipeDecisionCard
        {...props}
        primary={{ label: "Review", run: () => navigate("/mail/decisions") }}
        secondary={{ label: "Later", run: () => onLater() }}
      />
    );
  if ("managed" in item)
    return (
      <SwipeDecisionCard
        {...props}
        primaryOnly
        primary={{ label: "Reply in Mail", run: () => navigate("/mail/decisions") }}
        secondary={{ label: "Reply in Mail", run: () => navigate("/mail/decisions") }}
      />
    );
  if ("rule" in item)
    return (
      <MailRuleActions
        id={item.rule.id}
        onChanged={onChanged}
        renderCard={(_name, evidence, activate, activationDisabled) => (
          <SwipeDecisionCard
            {...props}
            summary=""
            binary
            primary={{ label: "Accept", run: activate, disabled: activationDisabled }}
            secondary={{ label: "Decline", run: () => answer.mutate("decline") }}
          >
            {evidence}
          </SwipeDecisionCard>
        )}
      />
    );
  return (
    <SwipeDecisionCard
      {...props}
      summary={!compact && "review" in item ? "" : item.summary}
      binary
      primary={{ label: "Accept", run: () => answer.mutate("accept") }}
      secondary={{ label: "Decline", run: () => answer.mutate("decline") }}
    >
      {!compact && "review" in item && (
        <ItemGroup>
          <Item size="xs">
            <ItemContent>
              <ItemTitle>{item.summary}</ItemTitle>
              <p>
                {item.review.transaction.accountName} · {item.review.transaction.date}
              </p>
            </ItemContent>
          </Item>
        </ItemGroup>
      )}
    </SwipeDecisionCard>
  );
}

export function DemoDecisions({
  userId,
  workspace,
  stack = false,
  chat = false,
  onDecision,
  replyRef,
}: {
  userId: string;
  timeZone: string;
  workspace?: AgentAccessDomain;
  stack?: boolean;
  chat?: boolean;
  onDecision?: (domain: AgentAccessDomain | null, count: number) => void;
  replyRef?: Ref<ChatDecision>;
}) {
  const client = useQueryClient();
  const [params] = useSearchParams();
  const search = stack ? "" : workspaceSearchFromParams(params).trim().toLocaleLowerCase();
  const [selected, setSelected] = useState("");
  const [deferring, setDeferring] = useState(false);
  const query = useQuery({
    queryKey: decisionsQueryKey(userId),
    refetchInterval: 15_000,
    queryFn: readDecisions,
  });
  const items = (query.data?.rows ?? []).filter(
    (item) =>
      (!chat || item.title.trim() || item.summary.trim()) &&
      (!workspace || item.domain === workspace) &&
      (!search ||
        [item.title, item.summary, workspaceIdentities[item.domain].label].some((value) =>
          value.toLocaleLowerCase().includes(search),
        )),
  );
  const index = Math.max(
    0,
    items.findIndex((item) => item.id === selected),
  );
  const current = items[index];
  useEffect(() => {
    onDecision?.(current?.domain ?? null, items.length);
  }, [current?.domain, items.length, onDecision]);
  async function refreshReviews() {
    await Promise.all([
      client.invalidateQueries({ queryKey: decisionsQueryKey(userId) }),
      client.invalidateQueries({ queryKey: ["agent-access-work-items"] }),
      client.invalidateQueries({ queryKey: ["mail-rules"] }),
    ]);
  }
  async function defer(item: Decision) {
    if (deferring || !query.data) return;
    setDeferring(true);
    const id = toast.loading("Scheduling reminder…");
    try {
      await api.deferWorkspaceDecision({
        workspace: item.workspace,
        id: item.id,
        revision: item.revision,
        date: query.data.date,
      });
      if (stack) setSelected(items[(index + 1) % items.length]?.id ?? "");
      await refreshReviews();
      toast.success("Hidden until tomorrow", { id });
    } catch {
      toast.error("Couldn’t confirm the reminder. Refresh and try again.", { id });
      void refreshReviews();
    } finally {
      setDeferring(false);
    }
  }
  if (chat && !current && !query.isError && !query.data?.unavailable.length) return null;
  return (
    <section
      className={
        stack ? "grid gap-3" : "wide-page mx-auto grid w-full max-w-3xl content-start gap-4 pb-8"
      }
      aria-label={chat ? "Manager decision request" : stack ? "Decision stack" : "Decision list"}
    >
      {!chat && (
        <header className="flex flex-wrap items-center justify-between gap-2">
          {stack ? (
            <span className="text-xs text-muted-foreground" aria-live="polite">
              {current ? `${index + 1} of ${items.length}` : "0 pending"}
            </span>
          ) : (
            <h2 className="text-xl font-semibold">
              {workspace ? `${workspaceIdentities[workspace].label} decisions` : "All decisions"}
            </h2>
          )}
          {stack && (
            <Button variant="ghost" size="sm" asChild>
              <Link to="/reviews">View all</Link>
            </Button>
          )}
        </header>
      )}
      {!stack && (
        <nav aria-label="Decision workspaces" className="flex flex-wrap gap-1">
          <Button variant={!workspace ? "secondary" : "ghost"} size="sm" asChild>
            <Link to="/reviews">All</Link>
          </Button>
          {(["calendar", "mail", "tasks", "finances"] as const).map((domain) => (
            <Button
              key={domain}
              variant={workspace === domain ? "secondary" : "ghost"}
              size="sm"
              asChild
            >
              <Link to={`/${domain}/decisions`}>{workspaceIdentities[domain].label}</Link>
            </Button>
          ))}
        </nav>
      )}
      {!stack && <WorkspaceSearch label="Search decisions" />}
      <QueryFeedback query={query} title="Couldn’t load workspace decisions." />
      {query.data?.unavailable.some((domain) => !workspace || workspace === domain) && (
        <p className="text-sm text-muted-foreground">Some workspace decisions are unavailable.</p>
      )}
      {(stack && current ? [current] : items).map((item) => (
        <DecisionMutationScope
          key={workspaceDecisionKey(item)}
          userId={userId}
          workspace={item.domain}
          itemId={item.id}
        >
          {(busy) => (
            <div className="grid min-w-0 gap-2">
              <DecisionCard
                item={item}
                compact={chat}
                onLater={() => setSelected(items[(index + 1) % items.length]?.id ?? "")}
                replyRef={chat ? replyRef : undefined}
                busy={busy}
                onChanged={refreshReviews}
              />
              <fieldset
                className="flex flex-wrap justify-between gap-1"
                aria-label="Queue controls"
              >
                {!chat && (
                  <Button
                    disabled={busy || deferring || "managed" in item}
                    variant="ghost"
                    size="sm"
                    onClick={() => void defer(item)}
                  >
                    Remind me tomorrow
                  </Button>
                )}
                {stack && (!chat || items.length > 1) && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || items.length < 2}
                    onClick={() => setSelected(items[(index + 1) % items.length]?.id ?? "")}
                  >
                    Next
                  </Button>
                )}
              </fieldset>
            </div>
          )}
        </DecisionMutationScope>
      ))}
      {!current && (
        <p className="text-sm text-muted-foreground">
          {query.isPending
            ? "Checking workspace decisions…"
            : search
              ? "No matching decisions."
              : "No decisions available right now."}
        </p>
      )}
    </section>
  );
}
