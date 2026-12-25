import {
  ApiClientError,
  approveCompleteFinanceReview,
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
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Actions } from "../../components/forms/form-rows";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useTheme } from "../../theme";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, financeWriteFailure, revokedAccess } from "./mutations";
import { financeLabel } from "./presentation";
import { Card, Copy, FinanceRow, ReadState, Section } from "./ui";

const shownChanges = 5;
const reviewTitle = (review: FinanceActionReview) =>
  review.actionKind === "maintenance_turn"
    ? "Maintained finances"
    : financeLabel(review.actionKind);

/** A notification targets its exact row even after another device decides it. */
export function ActionReviews({
  approvalId,
  questionId,
}: {
  approvalId?: string;
  questionId?: string;
} = {}) {
  const { owner, api } = useFinance();
  const targeted = !!(approvalId || questionId);
  const reviews = ["finances", owner, "action-reviews", approvalId];
  const query = useInfiniteQuery({
    queryKey: reviews,
    meta: { scopedReadFeedback: true },
    enabled: !!owner && (!targeted || !!approvalId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      approvalId
        ? api.listFinanceActionReviews(1, approvalId)
        : pageParam
          ? api.listFinanceActionReviews(200, undefined, pageParam)
          : api.listFinanceActionReviews(200),
    getNextPageParam: (page) => (page.length === 200 ? page.at(-1)?.id : undefined),
  });
  const questions = useInfiniteQuery({
    queryKey: ["finances", owner, "action-questions", questionId],
    meta: { scopedReadFeedback: true },
    enabled: !!owner && (!targeted || !!questionId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.listFinanceQuestions(questionId ? 1 : 50, questionId, pageParam),
    getNextPageParam: (page) => (page.length === 50 ? page.at(-1)?.id : undefined),
  });
  const waiting = query.isEnabled
    ? (query.data?.pages.flat() ?? []).filter((review) =>
        approvalId ? review.id === approvalId : review.status === "pending",
      )
    : [];
  const prompts = questions.isEnabled
    ? (questions.data?.pages.flat() ?? []).filter(
        (question) => !questionId || question.id === questionId,
      )
    : [];
  return (
    <Section title={targeted ? "Requested review" : "Questions and approvals"}>
      {questions.isEnabled && (
        <ReadState query={questions}>
          <View style={{ gap: 12 }}>
            {prompts.map((question) =>
              question.resolution ? (
                <Copy secondary key={question.id}>
                  This question was already {question.resolution}.
                </Copy>
              ) : (
                <ActionQuestion
                  key={JSON.stringify([owner, question.id, question.revision])}
                  question={question}
                />
              ),
            )}
            {questions.hasNextPage && (
              <FinanceRow
                title="More questions"
                onPress={questions.isFetching ? undefined : () => void questions.fetchNextPage()}
              />
            )}
          </View>
        </ReadState>
      )}
      {query.isEnabled && (
        <ReadState query={query}>
          <View style={{ gap: 12 }}>
            {waiting.map((review) =>
              review.status === "pending" ? (
                <ActionReviewCard
                  key={review.id}
                  reviews={reviews}
                  review={review}
                  readAt={query.dataUpdatedAt}
                  summaryReady={!query.isError && query.fetchStatus === "idle"}
                />
              ) : (
                <Copy key={review.id} secondary>
                  This review was already {review.status}.
                </Copy>
              ),
            )}
            {!targeted && !waiting.length && (
              <Copy secondary>No changes waiting for your approval.</Copy>
            )}
            {query.hasNextPage && (
              <FinanceRow
                title="More approvals"
                onPress={query.isFetching ? undefined : () => void query.fetchNextPage()}
              />
            )}
          </View>
        </ReadState>
      )}
      {targeted &&
        !waiting.length &&
        !prompts.length &&
        !query.isLoading &&
        !questions.isLoading &&
        !query.isError &&
        !questions.isError && (
          <Copy secondary>This review is unavailable. It may have expired or been replaced.</Copy>
        )}
    </Section>
  );
}

function ActionQuestion({ question }: { question: FinanceQuestion }) {
  const { owner, api } = useFinance();
  const t = useTheme();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<FinanceAnswerDraft>({});
  const fields = financeAnswerFields(question, draft);
  const description = financeReimbursementDescription(question);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const needsAccounts = question.expectedAnswer.some(isAccountAnswer);
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), needsAccounts);
  // A nested answer has no fields a person could fill in, so it is given in the conversation.
  const nested = (field: (typeof fields)[number]) =>
    field.type === "object" || field.type === "object_array";
  const structured =
    fields.some((field) => field.required && nested(field)) || fields.every(nested);
  const value = encodeFinanceAnswer(question, draft, accounts.data?.accounts);
  async function submit() {
    if (!owner || busy.current || !value || !question.revision) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Saving your answer…").loading();
    try {
      const outcome = await api.answerFinanceQuestion(question.id, value, question.revision);
      if (!live.current) return void dismissToast(id);
      if (outcome.status === "pending_review" || outcome.status === "applied") {
        setDraft({});
        actionToast(
          outcome.status === "pending_review"
            ? "Answer saved. Approval is still required."
            : "Answer saved and applied.",
        ).success({ id });
      } else
        actionToast("This question needs more information. Check the requested fields.").info({
          id,
        });
    } catch (error) {
      if (!live.current) return void dismissToast(id);
      actionToast(
        error instanceof ApiClientError && error.status === 409
          ? "This question changed. Check the current fields before answering."
          : "Couldn’t confirm your answer. Check the latest question before trying again.",
      ).error({ id });
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["finances", owner] });
      void queryClient.invalidateQueries({ queryKey: ["decisions", owner] });
      busy.current = false;
      if (live.current) setPending(false);
    }
  }
  return (
    <Card>
      <Copy>{question.prompt}</Copy>
      <Copy secondary>{question.why}</Copy>
      {description && <Copy>{description}</Copy>}
      {needsAccounts && <ReadState query={accounts}>{null}</ReadState>}
      {!question.revision || !fields.length ? (
        <Copy secondary>Review the source records with your Finance agent before continuing.</Copy>
      ) : structured ? (
        <SettingsAccentProvider workspace="finances">
          <Actions inset={false}>
            <Action
              label="Answer in chat"
              onPress={() => router.navigate("/finances/assistant?view=Conversation")}
            />
          </Actions>
        </SettingsAccentProvider>
      ) : (
        <SettingsAccentProvider workspace="finances">
          {fields.map((field) => {
            // An optional nested answer is left out: nobody should have to type one.
            if (nested(field)) return null;
            const options = financeAnswerOptions(question, field, accounts.data?.accounts);
            const raw = draft[field.name];
            const set = (value: string | null) =>
              setDraft((current) => ({ ...current, [field.name]: value }));
            const label = financeAnswerLabel(field, question);
            return (
              <View key={field.name} style={{ gap: 8 }}>
                <Copy>
                  {label}
                  {field.required ? "" : " (optional)"}
                </Copy>
                {options ? (
                  options.map((option) => (
                    <FinanceRow
                      key={option.value}
                      title={option.label}
                      value={raw === option.value ? "Selected" : undefined}
                      onPress={pending ? undefined : () => set(option.value)}
                    />
                  ))
                ) : (
                  <TextInput
                    accessibilityLabel={label}
                    value={raw ?? ""}
                    maxLength={4000}
                    keyboardType={field.type === "number" ? "decimal-pad" : "default"}
                    placeholder={
                      field.type === "string_array" ? "Separate values with commas" : field.example
                    }
                    editable={!pending && raw !== null}
                    onChangeText={set}
                    style={{ color: t.ink, minHeight: 44, fontSize: 17 }}
                  />
                )}
                {field.nullable && (
                  <FinanceRow
                    title={raw === null ? "Enter a value" : "Leave unset"}
                    onPress={pending ? undefined : () => set(raw === null ? "" : null)}
                  />
                )}
              </View>
            );
          })}
          <Actions inset={false}>
            <Action label="Answer" disabled={pending || !value} onPress={() => void submit()} />
          </Actions>
        </SettingsAccentProvider>
      )}
    </Card>
  );
}

function ActionReviewCard({
  review: summary,
  reviews,
  readAt,
  summaryReady,
}: {
  review: FinanceActionReview;
  reviews: readonly unknown[];
  summaryReady: boolean;
  /** When the reviews were last read successfully. */
  readAt: number;
}) {
  const { api, owner } = useFinance();
  const needed = needsFinanceManifest(summary);
  const manifestKey = ["action-reviews", "manifest", summary.id, summary.fingerprint];
  const manifest = useFinanceRead(
    manifestKey,
    (client) => loadCompleteFinanceReview(client, summary),
    needed,
  );
  const review = (needed && manifest.data) || summary;
  const incomplete =
    !summaryReady ||
    (needed && (!manifest.data || manifest.isError || manifest.fetchStatus !== "idle"));
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  // After an outcome nobody confirmed, the card waits for a fresh read of the reviews.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const busy = useRef(false);
  const active = useRef(true);
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const current = () => active.current && currentOwner.current === owner;
  const title = reviewTitle(review);
  const [showAll, setShowAll] = useState(false);
  // How many reads had succeeded when the outcome was found unconfirmed. Only a read that
  // succeeds after that settles the doubt: the check below, or a Retry after it failed.
  const uncertainAfter = useRef<number | null>(null);
  const settle = () => {
    const reads = client.getQueryState(reviews)?.dataUpdateCount ?? 0;
    if (uncertainAfter.current !== null && reads > uncertainAfter.current) {
      uncertainAfter.current = null;
      setUnconfirmed(false);
    }
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: a newer successful read is the trigger.
  useEffect(settle, [readAt]);

  async function decide(action: "approve" | "dismiss") {
    if (!owner || busy.current || unconfirmed || (action === "approve" && incomplete)) return;
    busy.current = true;
    setPending(true);
    const approving = action === "approve";
    const id = actionToast(approving ? "Approving…" : "Dismissing…").loading();
    try {
      if (approving) {
        const outcome = await approveCompleteFinanceReview(api, review);
        if (!current()) return void dismissToast(id);
        if (outcome.status === "applied") actionToast("Approved and applied").success({ id });
        else if (outcome.status === "needs_input")
          actionToast(
            "Not applied. nohmi needs an answer from you before this change can go ahead.",
          ).info({ id });
        else actionToast("Not applied. This change now needs a new review.").info({ id });
      } else {
        const result = await api.dismissFinanceActionReview(review.id);
        if (!current()) return void dismissToast(id);
        if (result.status === "dismissed") actionToast("Review dismissed").success({ id });
        else
          actionToast(`Nothing was dismissed. This review was already ${result.status}.`).info({
            id,
          });
      }
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    } catch (error) {
      if (!current()) return void dismissToast(id);
      if (financeWriteFailure(error) === "revoked") {
        actionToast(revokedAccess).error({ id });
        void client.invalidateQueries({ queryKey: reviews });
      } else if (error instanceof ApiClientError && [404, 409].includes(error.status)) {
        actionToast(
          approving && needed
            ? "Nothing was applied. Reloading the review. Check all changes before approving again."
            : approving
              ? "Nothing was applied. This review changed or is no longer waiting for approval."
              : "Nothing was dismissed. This review is no longer available.",
        ).error({ id });
        // Proof lifetime is independent of the summary fingerprint. Clear the
        // rejected proof so a failed refresh cannot leave it available for retry.
        await Promise.all([
          needed &&
            client.resetQueries({ queryKey: ["finances", owner, ...manifestKey], exact: true }),
          client.invalidateQueries({ queryKey: reviews, exact: true }),
        ]);
      } else if (confirmedRejection(error)) {
        actionToast(
          approving
            ? "Couldn’t approve this change. Nothing was applied."
            : "Couldn’t dismiss this review. Nothing was changed.",
        ).error({ id });
        void client.invalidateQueries({ queryKey: reviews });
      } else {
        uncertainAfter.current = client.getQueryState(reviews)?.dataUpdateCount ?? 0;
        setUnconfirmed(true);
        actionToast(
          `Couldn’t confirm the ${approving ? "approval" : "dismissal"}. Checking the latest state before you try again.`,
        ).error({ id });
        // Only a read that starts now and succeeds shows whether the decision landed; a read
        // already under way is cancelled and replaced, so it cannot release the card.
        void client.refetchQueries({ queryKey: reviews }).then(() => {
          if (current()) settle();
        });
      }
    } finally {
      busy.current = false;
      if (active.current) setPending(false);
    }
  }

  const locked = pending || unconfirmed;
  const more = review.changes.length - shownChanges;
  return (
    <Card>
      <Copy>{title}</Copy>
      <Copy secondary>{review.rationale}</Copy>
      {needed && (
        <ReadState query={manifest}>
          <Copy>{review.changes.length} proposed changes</Copy>
        </ReadState>
      )}
      <View style={{ gap: 4 }}>
        {review.changes.slice(0, showAll ? undefined : shownChanges).map((change, index) => (
          // Summaries are free text and may repeat; their order is the stable identity.
          // biome-ignore lint/suspicious/noArrayIndexKey: the list is never reordered
          <Copy key={index}>{change.summary}</Copy>
        ))}
      </View>
      {showAll &&
        financeEvidenceLabels(review).map((ref) => (
          <Copy key={ref} secondary>
            {ref}
          </Copy>
        ))}
      {(more > 0 || review.sourceRefs.length > 0) && (
        // Approve applies every change, so every change can be read first.
        <SettingsAccentProvider workspace="finances">
          <Actions inset={false}>
            <Action
              label={
                showAll
                  ? "Show fewer changes"
                  : more <= 0
                    ? "Show evidence"
                    : `Show ${more} more ${more === 1 ? "change" : "changes"}`
              }
              accessibilityLabel={`${showAll ? "Show fewer changes" : more <= 0 ? "Show evidence" : `Show ${more} more ${more === 1 ? "change" : "changes"}`} in ${title}`}
              onPress={() => setShowAll((value) => !value)}
            />
          </Actions>
        </SettingsAccentProvider>
      )}
      {review.assumptions.length > 0 && (
        <Copy secondary>{`Assumes: ${review.assumptions.join(" ")}`}</Copy>
      )}
      <SettingsAccentProvider workspace="finances">
        <Actions inset={false}>
          <Action
            label="Approve"
            accessibilityLabel={`Approve ${title}`}
            disabled={locked || incomplete}
            onPress={() => void decide("approve")}
          />
          <Action
            label="Dismiss"
            accessibilityLabel={`Dismiss ${title}`}
            destructive
            disabled={locked}
            onPress={() => void decide("dismiss")}
          />
        </Actions>
      </SettingsAccentProvider>
    </Card>
  );
}
