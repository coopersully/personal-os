import {
  type AnswerFinanceReviewInput,
  type FinanceInboxCase,
  type FinanceReviewResolution,
  type FinanceToolResult,
  financeReviewResolutionSchema,
  idSchema,
} from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ContentSkeleton } from "@/components/content-skeleton";
import { CircleCheckIcon } from "@/components/icons";
import { MaterialEmpty } from "@/components/material-state";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogBody,
} from "@/components/responsive-dialog";
import { SearchableSelect } from "@/components/searchable-select";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/settings-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
import { api, errorMessage } from "../../api.js";
import { InlineError } from "../../components/async-state.js";
import { FeedbackForm } from "../../components/feedback-form.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { FinanceContextualQuestionPage } from "./contextual-question.js";
import { formatMoney } from "./format.js";
import { requireFinanceResult } from "./position-material.js";
import { FinanceReviewBacklog } from "./review-backlog.js";
import { savedClarification } from "./review-note.js";
import { FinanceAgentReviewQueue } from "./review-queue.js";
import { TransactionSummary } from "./transaction-summary.js";

const inboxKey = ["finance-inbox"];
const resolutions = {
  classify_transaction: "Choose a category",
  link_transactions: "Link another transaction",
  clarify: "Leave a note for maintenance",
  dismiss: "Dismiss with a reason",
} as const;
type ResolutionType = keyof typeof resolutions;
type Relationship = Extract<FinanceReviewResolution, { type: "link_transactions" }>["relationship"];

function evidenceTransactionIds(review: FinanceInboxCase) {
  const evidence = review.evidence;
  const proposed = review.proposedResolution;
  const candidates: unknown[] = [
    review.transactionId,
    evidence.transactionId,
    evidence.relatedTransactionId,
    proposed?.relatedTransactionId,
    ...(Array.isArray(evidence.transactionIds) ? evidence.transactionIds : []),
  ];
  if (Array.isArray(evidence.sourceRefs)) {
    for (const ref of evidence.sourceRefs) {
      if (
        ref &&
        typeof ref === "object" &&
        "type" in ref &&
        ref.type === "finance_transaction" &&
        "id" in ref
      )
        candidates.push(ref.id);
    }
  }
  return [
    ...new Set(
      candidates.filter((candidate): candidate is string => idSchema.safeParse(candidate).success),
    ),
  ];
}

type ReviewedLeg = NonNullable<AnswerFinanceReviewInput["expectedEdits"]>[number];

function TransactionEvidence({
  id,
  onReviewed,
}: {
  id: string;
  onReviewed: (leg: ReviewedLeg) => void;
}) {
  const transaction = useQuery({
    queryKey: ["finance-transaction", id],
    queryFn: () => api.getFinanceTransaction(id),
  });
  const record = transaction.data?.data;
  useEffect(() => {
    if (record?.id !== id || !record.editRevision || !record.updatedAt) return;
    onReviewed({
      transactionId: id,
      expectedEditRevision: record.editRevision,
      expectedTransactionUpdatedAt: record.updatedAt,
    });
  }, [id, onReviewed, record]);
  return (
    <Item>
      <ItemContent>
        <ItemTitle>
          <Link
            className="underline underline-offset-4"
            to={`/finances/transactions?transactionId=${encodeURIComponent(id)}`}
          >
            {record?.merchant ?? "Open transaction"}
          </Link>
        </ItemTitle>
        {transaction.isPending ? (
          <ContentSkeleton label="Loading transaction evidence" rows={3} />
        ) : null}
        {transaction.error ? (
          <InlineError
            error={transaction.error}
            retry={() => transaction.refetch()}
            stale={transaction.data !== undefined}
          />
        ) : null}
        {record ? (
          <ItemDescription>
            {record.date} ·{" "}
            {record.currencyCode
              ? new Intl.NumberFormat(undefined, {
                  style: "currency",
                  currency: record.currencyCode,
                }).format(record.amount)
              : `${record.amount} (currency unavailable)`}{" "}
            · {record.direction} · {record.pending ? "Pending" : "Posted"}
            {record.category ? ` · ${record.category}` : ""}
          </ItemDescription>
        ) : null}
      </ItemContent>
    </Item>
  );
}

export function FinanceReviewPage() {
  const [search] = useSearchParams();
  const contextualQuestion = search.get("contextualQuestion");
  return contextualQuestion ? (
    <FinanceContextualQuestionPage key={contextualQuestion} id={contextualQuestion} />
  ) : (
    <FinanceInboxReviewPage />
  );
}
function FinanceInboxReviewPage() {
  const queryClient = useQueryClient();
  const inbox = useQuery({
    queryKey: inboxKey,
    queryFn: async () => requireFinanceResult(await api.getFinanceInbox()),
  });
  const result = inbox.data;
  const question = result?.communication.nextQuestion;
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedItem = searchParams.get("item") ?? searchParams.get("case");
  const requestedQuestion = searchParams.get("question") ?? undefined;
  const requestedApproval = searchParams.get("approval") ?? undefined;
  const review =
    requestedItem !== null
      ? result?.data.find((item) => item.id === requestedItem)
      : requestedQuestion !== undefined || requestedApproval !== undefined
        ? undefined
        : (result?.data.find((item) => item.id === question?.id) ??
          (!question
            ? result?.data.find(
                (item) =>
                  item.resolution?.type === "clarify" ||
                  typeof item.evidence.clarification === "string",
              )
            : undefined));
  const [olderOpen, setOlderOpen] = useState(false);
  const targetedAgentWork = requestedQuestion !== undefined || requestedApproval !== undefined;
  function acceptResponse(response: FinanceToolResult<FinanceInboxCase[]>) {
    queryClient.setQueryData(inboxKey, response);
    void queryClient.invalidateQueries({
      predicate: (query) =>
        typeof query.queryKey[0] === "string" &&
        (query.queryKey[0].startsWith("finance-") ||
          query.queryKey[0] === "agent-access-work-items") &&
        query.queryKey[0] !== "finance-inbox",
    });
  }
  return (
    <section aria-label="Finance review" className="grid gap-4">
      <FinanceReviewBacklog />
      {inbox.error ? (
        <>
          <InlineError
            error={inbox.error}
            retry={() => inbox.refetch()}
            stale={inbox.data !== undefined}
          />
          <Button onClick={() => void inbox.refetch()} variant="outline">
            Reload review
          </Button>
        </>
      ) : null}
      {inbox.isPending ? <ContentSkeleton label="Loading Finance Inbox" rows={3} /> : null}
      {result?.communication.requiredDisclosures.map((disclosure) => (
        <Alert key={disclosure.message}>
          <AlertDescription>{disclosure.message}</AlertDescription>
        </Alert>
      ))}
      {result && result.data.length > 1 ? (
        <Field>
          <FieldLabel htmlFor="finance-inbox-item">Outstanding items</FieldLabel>
          <NativeSelect
            name="financeInboxItem"
            id="finance-inbox-item"
            value={review?.id ?? ""}
            onChange={(event) => setSearchParams({ item: event.target.value })}
          >
            {result.data.map((item) => (
              <NativeSelectOption key={item.id} value={item.id}>
                {item.context
                  ? `${item.context.date} · ${item.context.merchant} · ${item.context.amount}`
                  : (item.prompt ?? item.reason.replaceAll("_", " "))}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      {review ? (
        <ReviewQuestion
          key={review.id}
          onResponse={acceptResponse}
          prompt={
            question && review.id === question.id
              ? question.prompt
              : (review.prompt ?? "What should we know about this item?")
          }
          review={review}
          headline={result?.communication.headline ?? ""}
        />
      ) : null}
      {result &&
      !question &&
      result.data.length === 0 &&
      requestedItem === null &&
      !targetedAgentWork ? (
        <MaterialEmpty icon={<CircleCheckIcon />} title="No open Inbox questions">
          {result.communication.headline}
        </MaterialEmpty>
      ) : null}
      {result &&
      !review &&
      !targetedAgentWork &&
      (requestedItem !== null || result.data.length > 0) ? (
        <Alert>
          <AlertTitle>Review question unavailable</AlertTitle>
          <AlertDescription>
            The requested item is no longer available. It may have been resolved or may not belong
            to this account. Reload to request its current state.
          </AlertDescription>
          <Button onClick={() => void inbox.refetch()} variant="outline">
            Reload review
          </Button>
        </Alert>
      ) : null}
      <Collapsible onOpenChange={setOlderOpen} open={olderOpen || targetedAgentWork}>
        <CollapsibleTrigger asChild>
          <Button variant="ghost">Older questions and approvals</Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="grid gap-4 pt-4">
          <Button asChild variant="outline" className="justify-self-start">
            <Link to="/finances/review/legacy">Earlier transaction reviews</Link>
          </Button>
          {olderOpen || targetedAgentWork ? (
            <>
              <FinanceReviewHistory />
              <FinanceAgentReviewQueue
                questionId={requestedQuestion}
                approvalId={requestedApproval}
              />
            </>
          ) : null}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}

export function FinanceReviewHistory() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const history = useInfiniteQuery({
    queryKey: ["finance-review-history"],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api.listFinanceReviewHistory({ limit: 20, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const detail = useQuery({
    queryKey: ["finance-review-history-item", selectedId],
    queryFn: () => api.getFinanceReviewHistoryItem(selectedId ?? ""),
    enabled: selectedId !== null,
  });
  const items = history.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <section aria-label="Finance review history" className="grid gap-3">
      <h2 className="text-base font-medium">Review history</h2>
      {history.isPending ? (
        <ContentSkeleton label="Loading Finance review history" rows={3} />
      ) : null}
      {history.error ? (
        <InlineError
          error={history.error}
          retry={() => history.refetch()}
          stale={history.data !== undefined}
        />
      ) : null}
      {!history.isPending && !history.error && items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No review history yet.</p>
      ) : null}
      <ItemGroup>
        {items.map((item) => (
          <Item key={item.id}>
            <ItemContent>
              <ItemTitle>{item.context?.merchant ?? item.reason.replaceAll("_", " ")}</ItemTitle>
              <ItemDescription>
                {item.reason.replaceAll("_", " ")} ·{" "}
                {new Date(item.firstSeenAt).toLocaleDateString()}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Badge variant="outline">{item.status}</Badge>
              <Button size="sm" variant="outline" onClick={() => setSelectedId(item.id)}>
                View evidence{" "}
                <span className="sr-only">for {item.context?.merchant ?? item.reason}</span>
              </Button>
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
      {history.hasNextPage ? (
        <Button
          className="justify-self-start"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
          variant="outline"
        >
          {history.isFetchingNextPage ? "Loading more…" : "Load more history"}
        </Button>
      ) : null}
      <Dialog open={selectedId !== null} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent data-finance-dialog data-finance-size="wide">
          <DialogHeader>
            <DialogTitle>Finance review evidence</DialogTitle>
            <DialogDescription>
              Recorded context and the outcome for this exact review.
            </DialogDescription>
          </DialogHeader>
          <ResponsiveDialogBody>
            {detail.isPending ? <ContentSkeleton label="Loading review evidence" rows={3} /> : null}
            {detail.error ? (
              <InlineError
                error={detail.error}
                retry={() => detail.refetch()}
                stale={detail.data !== undefined}
              />
            ) : null}
            {detail.data ? (
              <div className="grid gap-3 text-sm">
                <p>{detail.data.prompt ?? detail.data.reason.replaceAll("_", " ")}</p>
                <p>Status: {detail.data.status}</p>
                {detail.data.archived ? (
                  <p className="text-sm text-muted-foreground">
                    Source removed. This review is retained as read-only history.
                  </p>
                ) : null}
                {detail.data.transactionId && !detail.data.archived ? (
                  <Link
                    className="underline underline-offset-4"
                    to={`/finances/transactions?transactionId=${encodeURIComponent(detail.data.transactionId)}`}
                  >
                    Open transaction
                  </Link>
                ) : null}
                {detail.data.resolution ? (
                  <FinanceReviewHistoryResolution
                    resolution={detail.data.resolution}
                    relatedAvailable={detail.data.relatedTransactionAvailable === true}
                  />
                ) : null}
                {detail.data.resolutionProvenance?.actorType === "user" ? (
                  <p>Recorded by you</p>
                ) : detail.data.resolutionProvenance?.actorType === "agent" ? (
                  <p>Recorded by an agent</p>
                ) : null}
                {detail.data.resolvedAt ? (
                  <p>Resolved {new Date(detail.data.resolvedAt).toLocaleString()}</p>
                ) : null}
                {detail.data.context ? (
                  <section aria-label="Source transaction context">
                    <h3 className="font-medium">
                      {detail.data.archived
                        ? "Context when source was removed"
                        : "Current source context"}
                    </h3>
                    <p>
                      {detail.data.context.merchant} · {detail.data.context.date}
                    </p>
                    <p>
                      {detail.data.context.accountName}
                      {detail.data.context.institution
                        ? ` · ${detail.data.context.institution}`
                        : ""}
                    </p>
                    <p>
                      {detail.data.context.amount}{" "}
                      {detail.data.context.currencyCode ?? "Currency unavailable"} ·{" "}
                      {detail.data.context.direction}
                      {detail.data.context.pending ? " · Pending" : ""}
                    </p>
                  </section>
                ) : null}
                {detail.data.retainedQuestions?.map((question) => (
                  <p key={question.id}>Question: {question.prompt}</p>
                ))}
                {detail.data.retainedAnswers?.map((answer) => (
                  <p key={answer.id}>Recorded answer: {answer.text}</p>
                ))}
                <details>
                  <summary>Source evidence</summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">
                    {JSON.stringify(detail.data.evidence, null, 2)}
                  </pre>
                </details>
              </div>
            ) : null}
          </ResponsiveDialogBody>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function FinanceReviewHistoryResolution({
  resolution,
  relatedAvailable,
}: {
  resolution: Record<string, unknown>;
  relatedAvailable: boolean;
}) {
  const relatedTransactionId =
    typeof resolution.relatedTransactionId === "string" &&
    idSchema.safeParse(resolution.relatedTransactionId).success
      ? resolution.relatedTransactionId
      : null;
  return (
    <section className="grid gap-1" aria-label="Recorded outcome">
      <h3 className="font-medium">Recorded outcome</h3>
      {typeof resolution.type === "string" ? (
        <p>Action: {resolution.type.replaceAll("_", " ")}</p>
      ) : null}
      {typeof resolution.answer === "string" ? <p>Recorded answer: {resolution.answer}</p> : null}
      {typeof resolution.rationale === "string" ? <p>Reason: {resolution.rationale}</p> : null}
      {typeof resolution.clarification === "string" ? (
        <p>Clarification: {resolution.clarification}</p>
      ) : null}
      {typeof resolution.meaning === "string" ? <p>Meaning: {resolution.meaning}</p> : null}
      {typeof resolution.relationship === "string" ? (
        <p>Relationship: {resolution.relationship.replaceAll("_", " ")}</p>
      ) : null}
      {typeof resolution.categoryId === "string" ? (
        <p>Category reference: {resolution.categoryId}</p>
      ) : null}
      {relatedTransactionId && relatedAvailable ? (
        <Link
          className="underline underline-offset-4"
          to={`/finances/transactions?transactionId=${encodeURIComponent(relatedTransactionId)}`}
        >
          Open related transaction
        </Link>
      ) : relatedTransactionId ? (
        <p>Related transaction reference: {relatedTransactionId} (source unavailable)</p>
      ) : null}
      {resolution.changes && typeof resolution.changes === "object" ? (
        <details>
          <summary>Profile changes</summary>
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">
            {JSON.stringify(resolution.changes, null, 2)}
          </pre>
        </details>
      ) : null}
    </section>
  );
}

export function ReviewQuestion({
  initialResolution = "clarify",
  review,
  prompt,
  headline,
  onResponse,
}: {
  initialResolution?: ResolutionType;
  review: FinanceInboxCase;
  prompt: string;
  headline: string;
  onResponse: (result: FinanceToolResult<FinanceInboxCase[]>) => void;
}) {
  // Capture the evidence displayed when the draft opened. Background refreshes
  // must not silently rebase an answer onto a changed decision.
  const [opened] = useState(() => ({
    expectedRevision: review.revision,
    expectedTransactionRevision: review.context?.revision,
  }));
  const [reviewedLegs, setReviewedLegs] = useState<Record<string, ReviewedLeg>>({});
  const rememberLeg = useCallback((leg: ReviewedLeg) => {
    setReviewedLegs((seen) =>
      seen[leg.transactionId] ? seen : { ...seen, [leg.transactionId]: leg },
    );
  }, []);
  const parsedProposal = financeReviewResolutionSchema.safeParse(review.proposedResolution);
  const proposal = parsedProposal.success ? parsedProposal.data : null;
  const [resolutionType, setResolutionType] = useState<ResolutionType>(initialResolution);
  const [answer, setAnswer] = useState("");
  const [categoryId, setCategoryId] = useState(
    proposal && "categoryId" in proposal ? proposal.categoryId : "",
  );
  const [relatedTransactionId, setRelatedTransactionId] = useState(
    proposal?.type === "link_transactions" ? proposal.relatedTransactionId : "",
  );
  const [relationship, setRelationship] = useState<Relationship>(
    proposal?.type === "link_transactions" ? proposal.relationship : "transfer",
  );
  const [cursor, setCursor] = useState<string | undefined>();
  const requestKey = useRef({ signature: "", key: "" });
  const categories = useQuery({
    queryKey: ["finance-categories"],
    queryFn: () => api.getFinanceCategories(),
  });
  const related = useQuery({
    queryKey: ["finance-review-related", cursor],
    queryFn: () => api.listFinanceTransactions({ limit: 50, cursor }),
    enabled: resolutionType === "link_transactions",
  });
  const mutation = useFeedbackMutation({
    feedback: { action: "save this review", safeToRetry: false, form: true },
    mutationFn: (input: AnswerFinanceReviewInput) => api.answerFinanceReview(review.id, input),
    onError: (error) => {
      if (errorMessage(error).includes("previously failed; use a new idempotency key")) {
        requestKey.current = { signature: "", key: "" };
      }
    },
    onSuccess: (response) => {
      if (response.outcome === "failed") {
        toast.error(response.communication.headline, { duration: Number.POSITIVE_INFINITY });
        requestKey.current = { signature: "", key: "" };
        return;
      }
      setAnswer("");
      requestKey.current = { signature: "", key: "" };
      onResponse(response);
    },
  });
  const evidenceIds = evidenceTransactionIds(review);
  const primaryId =
    typeof review.transactionId === "string"
      ? review.transactionId
      : typeof review.evidence.transactionId === "string"
        ? review.evidence.transactionId
        : null;
  const proposedCategory =
    proposal && "categoryId" in proposal
      ? categories.data?.find((category) => category.id === proposal.categoryId)
      : null;
  const primary = primaryId ? reviewedLegs[primaryId] : undefined;
  const counterpart = reviewedLegs[relatedTransactionId];
  const expectedEdits =
    resolutionType === "link_transactions" && primary && counterpart
      ? [primary, counterpart]
      : undefined;
  const missingSelection =
    (resolutionType === "classify_transaction" &&
      !categories.data?.some((category) => category.id === categoryId)) ||
    (resolutionType === "link_transactions" &&
      (!expectedEdits ||
        !idSchema.safeParse(relatedTransactionId).success ||
        relatedTransactionId === primaryId));
  const answerLimit = resolutionType === "classify_transaction" ? 500 : 1000;
  const clarification = savedClarification(review);
  const invalidAnswer =
    (resolutionType !== "classify_transaction" && !answer.trim()) ||
    answer.trim().length > answerLimit;
  function submit() {
    if (mutation.isPending || invalidAnswer || missingSelection) return;
    const value =
      answer.trim() ||
      `Categorized as ${categories.data?.find((category) => category.id === categoryId)?.name}.`;
    let resolution: FinanceReviewResolution;
    if (resolutionType === "classify_transaction")
      resolution = { type: "classify_transaction", categoryId, meaning: value };
    else if (resolutionType === "link_transactions")
      resolution = { type: "link_transactions", relatedTransactionId, relationship };
    else if (resolutionType === "dismiss") resolution = { type: "dismiss", rationale: value };
    else resolution = { type: "clarify", clarification: value };
    const signature = JSON.stringify({ answer: value, resolution, expectedEdits });
    if (signature !== requestKey.current.signature)
      requestKey.current = { signature, key: crypto.randomUUID() };
    mutation.mutate({
      ...opened,
      ...(expectedEdits ? { expectedEdits } : {}),
      answer: value,
      resolution,
      idempotencyKey: requestKey.current.key,
    });
  }
  return (
    <Card>
      <CardHeader>
        {headline ? <CardDescription>{headline}</CardDescription> : null}
        <CardTitle>
          <h2>{prompt}</h2>
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{review.reason.replaceAll("_", " ")}</Badge>
          <span className="text-sm text-muted-foreground">
            {formatMoney(review.impactAmount)} impact · Seen{" "}
            {new Date(review.lastSeenAt).toLocaleDateString()}
          </span>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {review.context ? (
          <div className="grid gap-2">
            <TransactionSummary transaction={review.context} />
            <p className="text-xs text-muted-foreground">
              {review.context.institution} · {review.context.accountName}
            </p>
          </div>
        ) : null}
        {clarification ? (
          <Alert>
            <AlertTitle>Note awaiting maintenance</AlertTitle>
            <AlertDescription>{clarification}</AlertDescription>
          </Alert>
        ) : null}
        {(["merchant", "date", "questionReason", "rationale", "summary"] as const).map((key) =>
          typeof review.evidence[key] === "string" ? (
            <p className="text-sm" key={key}>
              {review.evidence[key]}
            </p>
          ) : null,
        )}
        {evidenceIds.length ? (
          <ItemGroup aria-label="Transaction evidence">
            {evidenceIds.map((id) => (
              <TransactionEvidence onReviewed={rememberLeg} id={id} key={id} />
            ))}
          </ItemGroup>
        ) : (
          <p className="text-sm text-muted-foreground">
            This review does not include an exact transaction link. The source details above are the
            available evidence.
          </p>
        )}
        {review.context ? (
          <NearbyActivity context={review.context} transactionId={primaryId} />
        ) : null}
        {proposedCategory ? (
          <p className="text-sm">Proposed category: {proposedCategory.name}</p>
        ) : null}
        {proposal?.type === "link_transactions" ? (
          <p className="text-sm">Proposed relationship: {proposal.relationship}</p>
        ) : null}
        {categories.error ? (
          <InlineError
            error={categories.error}
            retry={() => categories.refetch()}
            stale={categories.data !== undefined}
          />
        ) : null}
        <FeedbackForm
          feedback={mutation.feedback}
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="finance-review-resolution">Resolution</FieldLabel>
              <NativeSelect
                className="w-full min-w-0"
                id="finance-review-resolution"
                value={resolutionType}
                disabled={mutation.isPending}
                onChange={(event) => setResolutionType(event.target.value as ResolutionType)}
              >
                {Object.entries(resolutions).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            {resolutionType === "classify_transaction" ? (
              <Field>
                <FieldLabel htmlFor="finance-review-category">Category</FieldLabel>
                <SearchableSelect
                  id="finance-review-category"
                  label="Category"
                  value={categoryId}
                  onValueChange={setCategoryId}
                  options={(categories.data ?? []).map((category) => ({
                    value: category.id,
                    label: category.name,
                  }))}
                  disabled={mutation.isPending || categories.isPending || categories.isError}
                  placeholder="Choose category"
                />
              </Field>
            ) : null}
            {resolutionType === "link_transactions" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="finance-review-relationship">Relationship</FieldLabel>
                  <NativeSelect
                    className="w-full min-w-0"
                    id="finance-review-relationship"
                    disabled={mutation.isPending}
                    value={relationship}
                    onChange={(event) => setRelationship(event.target.value as Relationship)}
                  >
                    {(
                      ["transfer", "reimbursement", "refund", "reversal", "duplicate"] as const
                    ).map((value) => (
                      <NativeSelectOption key={value} value={value}>
                        {value}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="finance-review-related">Related transaction</FieldLabel>
                  <NativeSelect
                    className="w-full min-w-0"
                    id="finance-review-related"
                    disabled={mutation.isPending || related.isPending}
                    value={relatedTransactionId}
                    onChange={(event) => setRelatedTransactionId(event.target.value)}
                  >
                    <NativeSelectOption value="">Choose transaction</NativeSelectOption>
                    {relatedTransactionId &&
                    !related.data?.items.some((item) => item.id === relatedTransactionId) ? (
                      <NativeSelectOption value={relatedTransactionId}>
                        Selected transaction (see evidence)
                      </NativeSelectOption>
                    ) : null}
                    {related.data?.items
                      .filter((item) => item.id !== primaryId)
                      .map((item) => (
                        <NativeSelectOption key={item.id} value={item.id}>
                          {item.date} · {item.merchant} · {item.amount}{" "}
                          {item.currencyCode ?? "currency unavailable"}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                </Field>
                {related.error ? (
                  <InlineError
                    error={related.error}
                    retry={() => related.refetch()}
                    stale={related.data !== undefined}
                  />
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {cursor ? (
                    <Button type="button" variant="ghost" onClick={() => setCursor(undefined)}>
                      Latest transactions
                    </Button>
                  ) : null}
                  {related.data?.nextCursor ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setCursor(related.data?.nextCursor ?? undefined)}
                    >
                      Earlier transactions
                    </Button>
                  ) : null}
                </div>
                {relatedTransactionId && !evidenceIds.includes(relatedTransactionId) ? (
                  <ItemGroup>
                    <TransactionEvidence onReviewed={rememberLeg} id={relatedTransactionId} />
                  </ItemGroup>
                ) : null}
              </>
            ) : null}
            <Field>
              <FieldLabel htmlFor="finance-review-answer">Your answer</FieldLabel>
              <Textarea
                name="financeReviewAnswer"
                id="finance-review-answer"
                value={answer}
                maxLength={answerLimit}
                disabled={mutation.isPending}
                onChange={(event) => setAnswer(event.target.value)}
                required={resolutionType !== "classify_transaction"}
              />
              {resolutionType === "classify_transaction" ? (
                <FieldDescription>A note is optional when choosing a category.</FieldDescription>
              ) : null}
              {resolutionType === "clarify" ? (
                <FieldDescription>
                  Your note stays with this item for the next maintenance pass. Choose a category or
                  link a transaction to apply a correction now.
                </FieldDescription>
              ) : null}
              {answer.trim().length > answerLimit ? (
                <FieldDescription>
                  Use {answerLimit} characters or fewer for this resolution.
                </FieldDescription>
              ) : null}
            </Field>
          </FieldGroup>

          <Button
            className="justify-self-start"
            disabled={mutation.isPending || invalidAnswer || missingSelection}
            type="submit"
          >
            {mutation.isPending ? "Saving answer…" : "Save answer"}
          </Button>
        </FeedbackForm>
      </CardContent>
    </Card>
  );
}

function NearbyActivity({
  context,
  transactionId,
}: {
  context: NonNullable<FinanceInboxCase["context"]>;
  transactionId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const bounds = (offset: number) => {
    const day = new Date(`${context.date}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + offset);
    return day.toISOString().slice(0, 10);
  };
  const from = bounds(-7);
  const to = bounds(7);
  const nearby = useQuery({
    queryKey: ["finance-review-nearby", context.accountId, from, to],
    queryFn: () =>
      api.listFinanceTransactions({ accountId: context.accountId, from, to, limit: 50 }),
    enabled: open,
  });
  const items = nearby.data?.items.filter((item) => item.id !== transactionId);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost">
          Nearby account activity
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-2">
        <p className="text-sm text-muted-foreground">
          Same account · {from} through {to}. Nearby activity does not establish a relationship.
        </p>
        {nearby.isPending ? <ContentSkeleton label="Loading nearby activity" rows={3} /> : null}
        {nearby.error ? (
          <InlineError
            error={nearby.error}
            retry={() => nearby.refetch()}
            stale={nearby.data !== undefined}
          />
        ) : null}
        <ItemGroup>
          {items?.map((item) => (
            <Item key={item.id}>
              <ItemContent>
                <ItemTitle>
                  <Link to={`/finances/transactions?transactionId=${encodeURIComponent(item.id)}`}>
                    {item.merchant}
                  </Link>
                </ItemTitle>
                <ItemDescription>
                  {item.date} · {item.amount} {item.currencyCode ?? "currency unavailable"} ·{" "}
                  {item.direction} · {item.pending ? "Pending" : "Posted"}
                </ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ItemGroup>
        {items?.length === 0 ? <p className="text-sm">No other activity in this window.</p> : null}
        {nearby.data?.nextCursor ? (
          <p className="text-sm">
            Showing the latest 50 records in this window.{" "}
            <Link to={`/finances/transactions?accountId=${encodeURIComponent(context.accountId)}`}>
              Open account transactions
            </Link>{" "}
            to inspect more.
          </p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}
