import { applyScheduleDecision } from "@personal-os/api-client/decisions";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { useLayoutEffect, useRef, useState } from "react";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { ChatFinanceReview } from "./chat-finance-review";
import { AttentionActions, ReviewActions } from "./review-actions";
import { SwipeDecisionCard } from "./swipe-decision-card";

export type ScheduleChoice = {
  id: string;
  recordId: string;
  revision: string | undefined;
  domain: "calendar" | "tasks";
  title: string;
  summary: string;
  kind: "decision";
};
export function ChatDecisionCard({
  item,
  userId,
  disabled,
  onChanged,
}: {
  item: AgentAccessWorkItem | ScheduleChoice;
  userId: string;
  disabled: boolean;
  onChanged: () => Promise<void>;
}) {
  const schedule = item.kind === "decision" ? item : null;
  const answer = useFeedbackMutation({
    feedback: { action: "save this schedule decision", safeToRetry: false, form: false },
    mutationFn: async (side: "accept" | "decline") => {
      if (!schedule) throw Error("Missing proposal");
      const result = await applyScheduleDecision(
        api,
        { workspace: schedule.domain, id: schedule.recordId, revision: schedule.revision },
        side,
      );
      if (result !== "applied" && result !== "denied")
        throw Error("Couldn’t confirm this schedule decision.");
      return result;
    },
    resultFeedback: (result) =>
      result === "denied"
        ? {
            resolved: false,
            message:
              "Check your signed-in account and workspace permissions to answer this decision.",
          }
        : undefined,
    onSettled: onChanged,
  });
  const domain = item.domain;
  if (!domain) return null;
  const summary =
    item.summary.trim() ||
    (item.kind !== "decision" && item.preview?.map((field) => field.value).join(" · ")) ||
    "";
  const props = {
    domain,
    title: item.title,
    summary: "",
    disabled,
    children: summary ? <DecisionContext key={summary} text={summary} /> : null,
  };
  if (item.kind === "decision")
    return (
      <SwipeDecisionCard
        {...props}
        binary
        disabled={disabled || answer.isPending}
        primary={{ label: "Yes", run: () => answer.mutate("accept") }}
        secondary={{ label: "No", run: () => answer.mutate("decline") }}
      />
    );
  if (item.id.startsWith("finance-review:"))
    return (
      <ChatFinanceReview item={item} userId={userId} disabled={disabled} onChanged={onChanged} />
    );
  if (item.id.startsWith("attention:"))
    return (
      <AttentionActions
        item={item}
        onChanged={onChanged}
        renderChoices={(resolve, dismiss, blocked) => (
          <SwipeDecisionCard
            {...props}
            disabled={disabled || blocked}
            primary={{ label: "Resolved", run: resolve }}
            secondary={{ label: "Dismiss", run: dismiss }}
          />
        )}
      />
    );
  return (
    <div className="grid min-w-0 gap-1 text-sm">
      <strong>{item.title}</strong>
      {summary && <DecisionContext key={summary} text={summary} />}
      <ReviewActions item={item} onChanged={onChanged} />
    </div>
  );
}

// Long reasons stay in the same two lines. Page them without moving the
// input or handing the user's keyboard focus to another window.
function DecisionContext({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    function measure() {
      if (!node?.clientHeight) return;
      const count = Math.ceil(node.scrollHeight / node.clientHeight);
      setPages(count);
      setPage((value) => Math.min(value, count - 1));
      node.scrollTop = Math.min(page, count - 1) * node.clientHeight;
    }
    measure();
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [page]);
  return (
    <div className="chat-decision-context flex items-center gap-1 text-muted-foreground">
      <span className="chat-decision-text min-w-0 flex-1" ref={ref}>
        {text}
      </span>
      {pages > 1 && (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`More context, page ${page + 1} of ${pages}`}
          onClick={() => setPage((page + 1) % pages)}
        >
          {page + 1}/{pages}
        </Button>
      )}
    </div>
  );
}
