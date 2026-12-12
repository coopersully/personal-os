import { financeActionTarget } from "@personal-os/client-features/navigation";
import type { AgentAccessDomain, AgentAccessWorkItem } from "@personal-os/domain";
import { useIsMutating, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { QueryFeedback } from "@/components/async-state";
import { ContentSkeleton } from "@/components/content-skeleton";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { workspaceIdentities } from "@/components/workspace-identity";
import { api } from "../../api.js";
import { FinanceContextualQuestionPage } from "../finances/contextual-question.js";
import { FinanceReviewBacklog } from "../finances/review-backlog.js";
import { FinanceReviewHistory } from "../finances/review-page.js";
import { FinanceAgentReviewQueue } from "../finances/review-queue.js";
import { DecisionMutationScope, decisionMutationKey } from "./decision-mutation";
import { ReviewActions } from "./review-actions.js";

function FinanceHistoryDisclosure() {
  const [open, setOpen] = useState(false);
  const [backlogOpen, setBacklogOpen] = useState(false);
  return (
    <div className="grid gap-3">
      <Collapsible open={backlogOpen} onOpenChange={setBacklogOpen}>
        <CollapsibleTrigger asChild>
          <Button variant="outline">Review backlog and saved batches</Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-4">
          {backlogOpen ? <FinanceReviewBacklog /> : null}
        </CollapsibleContent>
      </Collapsible>
      <Collapsible onOpenChange={setOpen} open={open}>
        <CollapsibleTrigger asChild>
          <Button variant="ghost">Finance review history</Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-4">
          {open ? <FinanceReviewHistory /> : null}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export async function loadReviewSession(workspace: AgentAccessDomain, signal?: AbortSignal) {
  const first = await api.listAgentAccessWorkItems({ domain: workspace, limit: 10 });
  const items = [...first.items];
  let cursor = first.nextCursor;
  let unavailable = first.unavailableDomains.includes(workspace);
  while (cursor) {
    signal?.throwIfAborted();
    const page = await api.listAgentAccessWorkItems({ domain: workspace, limit: 10, cursor });
    items.push(...page.items);
    unavailable ||= page.unavailableDomains.includes(workspace);
    cursor = page.nextCursor;
  }
  return { items, unavailable };
}

export function ReviewFlowHost({
  userId,
  workspace,
  demo = false,
}: {
  userId: string;
  workspace: AgentAccessDomain | undefined;
  demo?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("review");
  if (
    !workspace ||
    !requested ||
    (workspace === "finances" && ["all", "needs_review", "resolved"].includes(requested))
  )
    return null;
  return demo && requested === "open" ? (
    <Navigate replace to={`/${workspace}/decisions`} />
  ) : (
    <ReviewFlow
      key={`${userId}:${workspace}:${requested}`}
      userId={userId}
      workspace={workspace}
      initialId={requested}
      onClose={() =>
        setParams(
          (current) => {
            const next = new URLSearchParams(current);
            next.delete("review");
            return next;
          },
          { replace: true },
        )
      }
    />
  );
}

function ReviewFlow({
  userId,
  workspace,
  initialId,
  onClose,
}: {
  workspace: AgentAccessDomain;
  initialId: string;
  userId: string;
  onClose: () => void;
}) {
  const [displayedId, setDisplayedId] = useState(initialId);
  const targeted = workspace === "finances" ? financeActionTarget(initialId) : undefined;
  const mutationKey = decisionMutationKey(userId, workspace, displayedId);
  const busy = useIsMutating({ mutationKey, exact: true }) > 0;
  const query = useQuery({
    queryKey: ["review-session", userId, workspace, initialId],
    queryFn: ({ signal }) => loadReviewSession(workspace, signal),
    enabled: !targeted,
    refetchOnWindowFocus: false,
    gcTime: 0,
    staleTime: 0,
  });
  return (
    <ResponsiveDialog
      open
      dismissible={!busy}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <ResponsiveDialogContent
        className="flex min-h-0 flex-col sm:max-w-2xl"
        showCloseButton={!busy}
      >
        <ResponsiveDialogHeader className="sr-only">
          <ResponsiveDialogTitle>
            {workspaceIdentities[workspace].label} reviews
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            One decision at a time. Leave anything you’re unsure about for later.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        {targeted ? (
          <ResponsiveDialogBody className="flex-1 pb-4 pr-12">
            <DecisionMutationScope userId={userId} workspace={workspace} itemId={initialId}>
              {(pending) => (
                <fieldset disabled={pending}>
                  <FinanceAgentReviewQueue {...targeted} />
                </fieldset>
              )}
            </DecisionMutationScope>
          </ResponsiveDialogBody>
        ) : query.isPending ? (
          <ContentSkeleton label="Loading your decisions…" rows={3} />
        ) : null}
        <QueryFeedback query={query} title="Couldn’t load your review session." />
        {workspace === "finances" && query.isError && !query.data ? (
          <ResponsiveDialogBody className="flex-1">
            <FinanceHistoryDisclosure />
          </ResponsiveDialogBody>
        ) : null}
        {query.data &&
        initialId !== "open" &&
        !query.data.items.some((item) => item.id === initialId) ? (
          <ResponsiveDialogBody className="flex-1 pb-4 pr-12">
            {workspace === "finances" && initialId.startsWith("finance-contextual:") ? (
              <DecisionMutationScope userId={userId} workspace={workspace} itemId={initialId}>
                {(pending) => (
                  <fieldset disabled={pending}>
                    <FinanceContextualQuestionPage
                      id={initialId.slice("finance-contextual:".length)}
                    />
                  </fieldset>
                )}
              </DecisionMutationScope>
            ) : (
              <p role="status">This review is no longer available. It may already be resolved.</p>
            )}
            {workspace === "finances" ? <FinanceHistoryDisclosure /> : null}
          </ResponsiveDialogBody>
        ) : query.data ? (
          <ReviewSession
            userId={userId}
            onDisplay={setDisplayedId}
            mutating={busy}
            initialItems={query.data.items}
            initialId={initialId}
            unavailable={query.data.unavailable}
            workspace={workspace}
          />
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function ReviewSession({
  userId,
  onDisplay,
  mutating,
  initialItems,
  initialId,
  unavailable,
  workspace,
}: {
  userId: string;
  onDisplay: (id: string) => void;
  mutating: boolean;
  initialItems: AgentAccessWorkItem[];
  initialId: string;
  unavailable: boolean;
  workspace: AgentAccessDomain;
}) {
  const client = useQueryClient();
  const [items, setItems] = useState(() =>
    [...initialItems].sort((a, b) => (a.id === initialId ? -1 : b.id === initialId ? 1 : 0)),
  );
  const [completed, setCompleted] = useState<string[]>([]);
  const [deferred, setDeferred] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const current = items.find((item) => !completed.includes(item.id) && !deferred.includes(item.id));
  const title = useRef<HTMLHeadingElement>(null);
  const currentId = current?.id;
  useLayoutEffect(() => {
    onDisplay(currentId ?? initialId);
  }, [currentId, initialId, onDisplay]);
  useEffect(() => {
    if (currentId) title.current?.focus();
  }, [currentId]);
  const total = initialItems.length;
  const remaining = total - completed.length;
  async function refresh() {
    if (!current) return;
    setChecking(true);
    setMessage("");
    try {
      const fresh = await loadReviewSession(workspace);
      if (fresh.unavailable) {
        setMessage(
          "Your change was submitted, but review status couldn’t be confirmed. Check again before continuing.",
        );
        return;
      }
      if (!fresh.items.some((item) => item.id === current.id)) {
        setCompleted((ids) => (ids.includes(current.id) ? ids : [...ids, current.id]));
      } else {
        setItems((records) =>
          records.map((item) => fresh.items.find((next) => next.id === item.id) ?? item),
        );
        setMessage("Your update was checked. This item still needs review.");
      }
      await client.invalidateQueries({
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
    } catch {
      setMessage(
        "Couldn’t confirm the result. Check again; this item hasn’t been counted as completed.",
      );
    } finally {
      setChecking(false);
    }
  }
  return (
    <>
      <div
        className="grid shrink-0 gap-2 px-4 pt-4 pb-3 md:px-0 md:pt-0 md:pb-0 pr-10"
        aria-live="polite"
      >
        <p className="text-sm text-muted-foreground">
          {completed.length} completed · {remaining} left · {total} total
          {unavailable ? " (available items)" : ""}
        </p>
        <Progress
          aria-label="Review progress"
          value={total ? (completed.length / total) * 100 : 0}
        />
      </div>
      <ResponsiveDialogBody className="flex-1">
        {unavailable ? (
          <p role="status">
            Some review sources couldn’t be checked. This session may be incomplete.
          </p>
        ) : null}
        {current ? (
          <Card
            key={current.id}
            className="animate-in fade-in slide-in-from-right-2 duration-150 motion-reduce:animate-none"
          >
            <CardHeader
              className={
                /^(finance-|mail-question:|mail-run:|mail-rule:)/.test(current.id)
                  ? "sr-only"
                  : undefined
              }
            >
              <CardTitle>
                <h3 ref={title} tabIndex={-1} className="outline-none">
                  {current.title}
                </h3>
              </CardTitle>
              <CardDescription>{current.summary}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              {current.preview?.length &&
              !/^(finance-|mail-question:|mail-rule:)/.test(current.id) ? (
                <dl className="grid gap-3 sm:grid-cols-2">
                  {current.preview.map((field) => (
                    <div key={field.label}>
                      <dt className="text-xs text-muted-foreground">{field.label}</dt>
                      <dd className="text-sm whitespace-pre-wrap break-words">{field.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              <DecisionMutationScope userId={userId} workspace={workspace} itemId={current.id}>
                {(pending) => (
                  <fieldset disabled={checking || pending} className="min-w-0">
                    <ReviewActions item={current} onChanged={refresh} />
                  </fieldset>
                )}
              </DecisionMutationScope>
            </CardContent>
          </Card>
        ) : (
          <div className="py-8 text-center">
            <h3 className="text-lg font-semibold">
              {remaining
                ? "That’s everything for this pass"
                : unavailable
                  ? "Available reviews complete"
                  : "You’re caught up"}
            </h3>
            <p className="text-sm text-muted-foreground">
              {remaining
                ? `${remaining} items left for later. They’ll be here when you’re ready.`
                : workspace === "finances"
                  ? `${completed.length} decisions completed in this session. Check the review backlog for other flagged transactions and review cases.`
                  : `${completed.length} decisions completed.`}
            </p>
          </div>
        )}
        {message ? (
          <p role="status" className="mt-3 text-sm">
            {message}
          </p>
        ) : null}
        {workspace === "finances" ? <FinanceHistoryDisclosure /> : null}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter className="shrink-0 flex-row justify-end">
        {current ? (
          <>
            <Button
              variant="ghost"
              disabled={checking || mutating}
              onClick={() => {
                setDeferred((ids) => [...ids, current.id]);
                setMessage("");
              }}
            >
              Later
            </Button>
            <Button
              variant="outline"
              disabled={checking || mutating}
              onClick={() => void refresh()}
            >
              {checking ? "Checking…" : "Check status"}
            </Button>
          </>
        ) : remaining ? (
          <Button onClick={() => setDeferred([])}>Review remaining</Button>
        ) : null}
      </ResponsiveDialogFooter>
    </>
  );
}
