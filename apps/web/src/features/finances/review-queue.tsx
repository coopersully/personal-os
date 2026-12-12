import {
  ApiClientError,
  approveCompleteFinanceReview,
  type CompleteFinanceReview,
  encodeFinanceAnswer,
  type FinanceAnswerDraft,
  financeAnswerFields,
  financeAnswerLabel,
  financeAnswerOptions,
  financeEvidenceLabels,
  financeReimbursementDescription,
  isAccountAnswer,
  loadCompleteFinanceReview,
  needsFinanceManifest,
} from "@personal-os/api-client";
import type { FinanceActionReview, FinanceQuestion } from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../api.js";
import { QueryFeedback } from "../../components/async-state.js";
import { MutationFeedback } from "../../components/mutation-feedback.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { financeReviewResult } from "./review-result.js";

const manifestKey = (review: FinanceActionReview) =>
  ["finance-action-reviews", "manifest", review.id, review.fingerprint] as const;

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
  const questions = useInfiniteQuery({
    queryFn: ({ pageParam }) =>
      pageParam
        ? api.listFinanceQuestions(50, undefined, pageParam)
        : api.listFinanceQuestions(50, questionId),
    queryKey: ["finance-questions", questionId],
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.length === 50 ? page.at(-1)?.id : undefined),
    enabled: approvalId === undefined || questionId !== undefined,
  });
  const reviewsKey = ["finance-action-reviews", approvalId];
  const reviews = useInfiniteQuery({
    queryFn: ({ pageParam }) =>
      pageParam
        ? api.listFinanceActionReviews(50, undefined, pageParam)
        : api.listFinanceActionReviews(50, approvalId),
    queryKey: reviewsKey,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => (page.length === 50 ? page.at(-1)?.id : undefined),
    enabled: questionId === undefined || approvalId !== undefined,
  });
  const refresh = async (resolved: boolean) => {
    if (resolved) await onChanged?.();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["finance-questions"] }),
      queryClient.invalidateQueries({ queryKey: ["finance-action-reviews"] }),
      queryClient.invalidateQueries({ queryKey: ["finance-status"] }),
      queryClient.invalidateQueries({ queryKey: ["agent-access-work-items"] }),
    ]);
  };
  const approve = useFeedbackMutation({
    feedback: {
      action: "approve this financial change",
      pending: "Approving…",
      safeToRetry: false,
      form: false,
    },
    mutationFn: (review: CompleteFinanceReview) => approveCompleteFinanceReview(api, review),
    onError: async (error, review) => {
      if (!(error instanceof ApiClientError && [404, 409].includes(error.status))) return;
      // The proof can expire while the summary and its fingerprint stay identical.
      await Promise.all([
        review.manifestProof &&
          queryClient.resetQueries({ queryKey: manifestKey(review), exact: true }),
        queryClient.invalidateQueries({ queryKey: reviewsKey, exact: true }),
      ]);
    },
    resultFeedback: (outcome) => financeReviewResult(outcome, "approve"),
    onSuccess: (outcome) => refresh(financeReviewResult(outcome, "approve").resolved),
  });
  const dismiss = useFeedbackMutation({
    feedback: {
      action: "dismiss this financial review",
      pending: "Dismissing…",
      safeToRetry: false,
      form: false,
    },
    mutationFn: api.dismissFinanceActionReview,
    resultFeedback: (outcome) => financeReviewResult(outcome, "dismiss"),
    onSuccess: (outcome) => refresh(financeReviewResult(outcome, "dismiss").resolved),
  });
  const pendingQuestions = questions.isEnabled
    ? (questions.data?.pages.flat() ?? []).filter((item) => !questionId || item.id === questionId)
    : [];
  const pendingReviews = reviews.isEnabled
    ? (reviews.data?.pages.flat() ?? []).filter((item) =>
        approvalId ? item.id === approvalId : item.status === "pending",
      )
    : [];
  const loading = questions.isLoading || reviews.isLoading;
  const targeted = questionId !== undefined || approvalId !== undefined;

  return (
    <section aria-label="Agent review work" className="grid gap-4">
      <QueryFeedback query={questions} title="Couldn’t load finance questions." />
      <QueryFeedback query={reviews} title="Couldn’t load finance approvals." />
      <MutationFeedback feedback={approve.feedback} />
      <MutationFeedback feedback={dismiss.feedback} />
      {loading ? <ContentSkeleton label="Loading Finance review work" rows={3} /> : null}
      {pendingQuestions.map((question) =>
        question.resolution ? (
          <p key={question.id}>This question was already {question.resolution}.</p>
        ) : (
          <QuestionCard
            key={JSON.stringify([question.id, question.revision])}
            refresh={refresh}
            question={question}
          />
        ),
      )}
      {questions.isEnabled && questions.hasNextPage && (
        <Button
          variant="outline"
          disabled={questions.isFetching}
          onClick={() => void questions.fetchNextPage()}
        >
          More questions
        </Button>
      )}
      {pendingReviews.map((review) =>
        review.status !== "pending" ? (
          <p key={review.id}>This review was already {review.status}.</p>
        ) : (
          <ReviewCard
            isPending={
              approve.isPending ||
              dismiss.isPending ||
              reviews.isError ||
              reviews.fetchStatus !== "idle"
            }
            key={review.id}
            onApprove={(complete) => approve.mutate(complete)}
            onDismiss={() => dismiss.mutate(review.id)}
            review={review}
          />
        ),
      )}
      {reviews.isEnabled && reviews.hasNextPage && (
        <Button
          variant="outline"
          disabled={reviews.isFetching}
          onClick={() => void reviews.fetchNextPage()}
        >
          More approvals
        </Button>
      )}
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
  question,
  refresh,
}: {
  question: FinanceQuestion;
  refresh: (resolved: boolean) => Promise<void>;
}) {
  const [draft, setDraft] = useState<FinanceAnswerDraft>({});
  const fields = financeAnswerFields(question, draft);
  const description = financeReimbursementDescription(question);
  const accounts = useQuery({
    queryKey: ["finance-accounts"],
    queryFn: () => api.listFinanceAccounts(),
    enabled: question.expectedAnswer?.some(isAccountAnswer) ?? false,
  });
  const answer = useFeedbackMutation({
    feedback: {
      action: "save this answer",
      pending: "Saving your answer…",
      safeToRetry: true,
      form: true,
    },
    mutationFn: ({ value, revision }: { value: string; revision: string }) =>
      api.answerFinanceQuestion(question.id, value, revision),
    resultFeedback: (outcome) => financeReviewResult(outcome, "answer"),
    onSuccess: async (outcome) => {
      const resolved = financeReviewResult(outcome, "answer").resolved;
      if (resolved) setDraft({});
      await refresh(resolved);
    },
    onError: () => refresh(false),
  });
  const value =
    question.expectedAnswer && encodeFinanceAnswer(question, draft, accounts.data?.accounts);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Badge>Question</Badge>
          <Badge variant="outline">{label(question.actionKind)}</Badge>
        </div>
        <CardTitle>{question.prompt}</CardTitle>
        <CardDescription>{question.why}</CardDescription>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="grid gap-3">
        <QueryFeedback query={accounts} title="Couldn’t load your accounts." />
        <MutationFeedback feedback={answer.feedback} />
        {!question.revision || !fields.length ? (
          <p>Review the source records with your Finance agent before continuing.</p>
        ) : (
          <fieldset disabled={answer.isPending} className="grid gap-3">
            {fields.map((field) => {
              const options = financeAnswerOptions(question, field, accounts.data?.accounts);
              const raw = draft[field.name];
              const set = (next: string | null) =>
                setDraft((current) => ({ ...current, [field.name]: next }));
              const label = financeAnswerLabel(field, question);
              const props = {
                "aria-label": label,
                value: raw ?? "",
                disabled: raw === null,
                onChange: (event: { target: { value: string } }) => set(event.target.value),
              };
              return (
                <div key={field.name} className="grid gap-1">
                  <span className="text-sm font-medium">
                    {label}
                    {field.required ? "" : " (optional)"}
                  </span>
                  {options ? (
                    <NativeSelect {...props}>
                      <NativeSelectOption value="">Choose an option</NativeSelectOption>
                      {options.map((option) => (
                        <NativeSelectOption key={option.value} value={option.value}>
                          {option.label}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  ) : field.type === "object" || field.type === "object_array" ? (
                    <Textarea
                      {...props}
                      placeholder={field.type === "object" ? "JSON object" : "JSON list of objects"}
                      maxLength={4000}
                    />
                  ) : (
                    <Input
                      {...props}
                      type={
                        field.type === "number"
                          ? "number"
                          : field.example === "YYYY-MM-DD"
                            ? "date"
                            : "text"
                      }
                      step="any"
                      placeholder={
                        field.type === "string_array"
                          ? "Separate values with commas"
                          : field.example
                      }
                      maxLength={4000}
                    />
                  )}
                  {field.nullable && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-pressed={raw === null}
                      onClick={() => set(raw === null ? "" : null)}
                    >
                      {raw === null ? "Enter a value" : "Leave unset"}
                    </Button>
                  )}
                </div>
              );
            })}
            <Button
              disabled={!value}
              onClick={() => {
                if (value && question.revision)
                  answer.mutate({ value, revision: question.revision });
              }}
            >
              Answer
            </Button>
          </fieldset>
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
    queryKey: manifestKey(summary),
    queryFn: () => loadCompleteFinanceReview(api, summary),
    enabled: needed,
  });
  const review = (needed && manifest.data) || summary;
  const incomplete =
    needed && (!manifest.data || manifest.isError || manifest.fetchStatus !== "idle");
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
