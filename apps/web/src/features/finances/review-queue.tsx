import {
  approveCompleteFinanceReview,
  type CompleteFinanceReview,
  financeEvidenceLabels,
  loadCompleteFinanceReview,
  needsFinanceManifest,
} from "@personal-os/api-client";
import type { FinanceActionReview, FinanceQuestion } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ContentSkeleton } from "@/components/content-skeleton";
import { CircleCheckIcon } from "@/components/icons";
import { MaterialEmpty } from "@/components/material-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item";
import { api } from "../../api.js";
import { QueryFeedback } from "../../components/async-state.js";
import { MutationFeedback } from "../../components/mutation-feedback.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";

function label(kind: string) {
  return kind === "maintenance_turn"
    ? "Maintained finances"
    : kind.replaceAll("_", " ").replace(/^./u, (value) => value.toUpperCase());
}

export function FinanceAgentReviewQueue({
  questionId,
  approvalId,
  onChanged,
}: {
  onChanged?: () => Promise<void>;
  questionId?: string | undefined;
  approvalId?: string | undefined;
} = {}) {
  const queryClient = useQueryClient();
  const questions = useQuery({
    queryFn: () => api.listFinanceQuestions(50, questionId),
    queryKey: ["finance-questions", questionId],
    enabled: approvalId === undefined,
  });
  const reviews = useQuery({
    queryFn: () => api.listFinanceActionReviews(50, approvalId),
    queryKey: ["finance-action-reviews", approvalId],
    enabled: questionId === undefined,
  });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const refresh = async () => {
    await onChanged?.();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["finance-questions"] }),
      queryClient.invalidateQueries({ queryKey: ["finance-action-reviews"] }),
      queryClient.invalidateQueries({ queryKey: ["finance-status"] }),
      queryClient.invalidateQueries({ queryKey: ["agent-access-work-items"] }),
    ]);
  };
  const answer = useFeedbackMutation({
    feedback: { action: "save this answer", safeToRetry: true, form: true },
    mutationFn: ({ id, value }: { id: string; value: string }) =>
      api.answerFinanceQuestion(id, value),
    onSuccess: refresh,
  });
  const approve = useFeedbackMutation({
    feedback: { action: "approve this financial change", safeToRetry: false, form: false },
    mutationFn: (review: CompleteFinanceReview) => approveCompleteFinanceReview(api, review),
    onSuccess: refresh,
  });
  const dismiss = useFeedbackMutation({
    feedback: { action: "dismiss this financial review", safeToRetry: false, form: false },
    mutationFn: api.dismissFinanceActionReview,
    onSuccess: refresh,
  });
  const pendingQuestions =
    approvalId === undefined
      ? (questions.data ?? []).filter((item) => questionId === undefined || item.id === questionId)
      : [];
  const pendingReviews =
    questionId === undefined
      ? (reviews.data ?? []).filter(
          (item) =>
            item.status === "pending" && (approvalId === undefined || item.id === approvalId),
        )
      : [];
  const loading = questions.isLoading || reviews.isLoading;
  const targeted = questionId !== undefined || approvalId !== undefined;

  return (
    <section aria-label="Agent review work" className="grid gap-4">
      <QueryFeedback query={questions} title="Couldn’t load finance questions." />
      <QueryFeedback query={reviews} title="Couldn’t load finance approvals." />
      <MutationFeedback feedback={answer.feedback} />
      <MutationFeedback feedback={approve.feedback} />
      <MutationFeedback feedback={dismiss.feedback} />
      {loading ? <ContentSkeleton label="Loading Finance review work" rows={3} /> : null}
      {pendingQuestions.map((question) => (
        <QuestionCard
          answer={answers[question.id] ?? ""}
          isPending={answer.isPending}
          key={question.id}
          onAnswer={(value) => answer.mutate({ id: question.id, value })}
          onChange={(value) => setAnswers((current) => ({ ...current, [question.id]: value }))}
          question={question}
        />
      ))}
      {pendingReviews.map((review) => (
        <ReviewCard
          isPending={approve.isPending || dismiss.isPending}
          key={review.id}
          onApprove={(complete) => approve.mutate(complete)}
          onDismiss={() => dismiss.mutate(review.id)}
          review={review}
        />
      ))}
      {!loading &&
      !questions.isError &&
      !reviews.isError &&
      pendingQuestions.length + pendingReviews.length === 0 ? (
        <MaterialEmpty
          icon={<CircleCheckIcon />}
          title={targeted ? "Requested review unavailable" : "Nothing needs review"}
        >
          {targeted
            ? "This item may have been resolved or may not belong to this account."
            : "Confident work is handled according to your Finance setting. Ambiguous activity will appear here."}
        </MaterialEmpty>
      ) : null}
    </section>
  );
}

function QuestionCard({
  answer,
  isPending,
  onAnswer,
  onChange,
  question,
}: {
  answer: string;
  isPending: boolean;
  onAnswer: (value: string) => void;
  onChange: (value: string) => void;
  question: FinanceQuestion;
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Badge>Question</Badge>
          <Badge variant="outline">{label(question.actionKind)}</Badge>
        </div>
        <CardTitle>{question.prompt}</CardTitle>
        <CardDescription>{question.why}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {question.choices.length ? (
          <div className="flex flex-wrap gap-2">
            {question.choices.map((choice) => (
              <Button
                disabled={isPending}
                key={choice.value}
                onClick={() => onAnswer(choice.value)}
                size="sm"
                variant="outline"
              >
                {choice.label}
              </Button>
            ))}
          </div>
        ) : (
          <div className="flex gap-2">
            <Input
              aria-label="Your answer"
              onChange={(event) => onChange(event.target.value)}
              placeholder="Add the missing detail"
              value={answer}
            />
            <Button
              disabled={isPending || answer.trim().length === 0}
              onClick={() => onAnswer(answer.trim())}
            >
              Answer
            </Button>
          </div>
        )}
        {question.sourceRefs.length ? (
          <p className="text-xs text-muted-foreground">
            Based on {question.sourceRefs.length} ledger source{" "}
            {question.sourceRefs.length === 1 ? "record" : "records"}.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ReviewCard({
  isPending,
  onApprove,
  onDismiss,
  review: summary,
}: {
  isPending: boolean;
  onApprove: (review: CompleteFinanceReview) => void;
  onDismiss: () => void;
  review: FinanceActionReview;
}) {
  const needed = needsFinanceManifest(summary);
  const manifest = useQuery({
    queryKey: ["finance-action-reviews", "manifest", summary.id, summary.fingerprint],
    queryFn: () => loadCompleteFinanceReview(api, summary),
    enabled: needed,
  });
  const review = (needed && manifest.data) || summary;
  const incomplete = needed && (!manifest.data || manifest.isError);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">Approval</Badge>
          <Badge variant="outline">{label(review.actionKind)}</Badge>
        </div>
        <CardTitle>
          {review.actionKind === "maintenance_turn"
            ? "Review one maintained ledger update"
            : `Review ${label(review.actionKind)}`}
        </CardTitle>
        <CardDescription>
          {incomplete
            ? "Partial preview"
            : `${review.changes.length} proposed ${review.changes.length === 1 ? "change" : "changes"}`}{" "}
          · prepared by {review.requestingAgentId}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {needed && <QueryFeedback query={manifest} title="Couldn’t load all changes." />}
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button size="sm" variant="ghost">
              See evidence and changes
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ItemGroup className="mt-2">
              {review.changes.map((change, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed manifest order may include the same entity twice
                <Item key={`${index}:${change.entityType}:${change.entityId}`} variant="outline">
                  <ItemContent>
                    <ItemTitle>{change.summary}</ItemTitle>
                    <ItemDescription>{change.entityType.replaceAll("_", " ")}</ItemDescription>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
            {financeEvidenceLabels(review).map((ref) => (
              <p key={ref} className="break-all text-xs text-muted-foreground">
                {ref}
              </p>
            ))}
            {review.assumptions.length ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Assumptions: {review.assumptions.join(" · ")}
              </p>
            ) : null}
          </CollapsibleContent>
        </Collapsible>
        <ItemActions>
          <Button disabled={isPending || incomplete} onClick={() => onApprove(review)}>
            Approve
          </Button>
          <Button disabled={isPending} onClick={onDismiss} variant="outline">
            Dismiss
          </Button>
        </ItemActions>
      </CardContent>
    </Card>
  );
}
