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
  isConflict,
  loadCompleteFinanceReview,
  needsFinanceManifest,
} from "@personal-os/api-client";
import {
  type FinanceActionReview,
  type FinanceQuestion,
  personCanAnswerFinanceQuestion,
} from "@personal-os/domain";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import type { RowAction } from "../../components/row-action-button";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useMounted } from "../../lib/use-mounted";
import { useTheme } from "../../theme";
import type { DecisionFace, WaitingCard } from "../decisions/decision-card";
import { DecisionsDone, useFinish } from "../decisions/decision-finish";
import { ThingPicture } from "../decisions/decision-pictures";
import { placeWords } from "../decisions/decision-stack";
import { SwipeCard } from "../decisions/swipe-card";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, financeWriteFailure, revokedAccess } from "./mutations";
import { financeLabel } from "./presentation";
import { Card, Copy, FinanceRow, ReadState, Section } from "./ui";

/** How much of a long reason the card itself shows; the rest opens under it. */
const shortReason = 180;
const reviewTitle = (review: FinanceActionReview) =>
  review.actionKind === "maintenance_turn"
    ? "Keep these finance updates?"
    : `${financeLabel(review.actionKind)}?`;

type Target = { approvalId?: string; questionId?: string };

/** Everything the Finance agent waits for: its questions first, then changes to approve. */
export function useFinanceApprovals({ approvalId, questionId }: Target = {}) {
  const { owner, api } = useFinance();
  const targeted = !!(approvalId || questionId);
  const reviews = ["finances", owner, "action-reviews", approvalId];
  const approvals = useInfiniteQuery({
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
  const found = {
    approvals: approvals.isEnabled
      ? (approvals.data?.pages.flat() ?? []).filter(
          (review) => !approvalId || review.id === approvalId,
        )
      : [],
    questions: questions.isEnabled
      ? (questions.data?.pages.flat() ?? []).filter(
          (question) => !questionId || question.id === questionId,
        )
      : [],
  };
  // Neither kind shows before both are read, so a card never slides in over the one being read.
  const settled = !approvals.isLoading && !questions.isLoading;
  const waiting = settled
    ? [
        ...found.questions
          // An agent's question about its own refused change asks the person nothing.
          .filter((item) => !item.resolution && personCanAnswerFinanceQuestion(item))
          .map((question) => ({
            key: JSON.stringify([owner, question.id, question.revision]),
            workspace: "finances" as const,
            question,
          })),
        ...found.approvals
          .filter(({ status }) => status === "pending")
          .map((review) => ({ key: review.id, workspace: "finances" as const, review })),
      ]
    : [];
  // A page of answered rows can still have open ones behind it, so it reads on until one is found.
  const searching = settled && !waiting.length;
  useEffect(() => {
    if (!searching) return;
    for (const query of [approvals, questions])
      if (query.hasNextPage && !query.isFetching && !query.isError) void query.fetchNextPage();
  }, [searching, approvals, questions]);
  return { approvals, questions, reviews, targeted, found, settled, waiting };
}
/** A question whose record can't be answered here yet, whatever the person does. */
export const unanswerable = (question: FinanceQuestion) =>
  !question.revision || !financeAnswerFields(question, {}).length;
type Approvals = ReturnType<typeof useFinanceApprovals>;

/** The agent's questions and changes, one card at a time. They swipe like every other card. */
export function FinanceApprovalStack({
  source: { approvals, questions, reviews, waiting },
  behind = [],
  onSkipped,
  onWaiting,
  finishes = true,
}: {
  source: Approvals;
  /** What the page asks after these, in the same stack. */
  behind?: readonly WaitingCard[];
  /** The person passed over all of these and the page has something else to ask. */
  onSkipped?: (() => void) | undefined;
  /** How many of these still wait, without the ones just answered. */
  onWaiting?: ((count: number) => void) | undefined;
  /** False when the page says itself that the last question is answered. */
  finishes?: boolean;
}) {
  // Answered ones leave at once. They stay mounted until the reviews no longer have them, so an
  // answer that wasn't saved brings its card back.
  const [left, setLeft] = useState<readonly string[]>([]);
  const offered = waiting.map(({ key }) => key).join("\n");
  useEffect(() => {
    const live = offered.split("\n");
    setLeft((keys) =>
      keys.every((key) => live.includes(key)) ? keys : keys.filter((key) => live.includes(key)),
    );
  }, [offered]);
  const asked = waiting.filter(({ key }) => !left.includes(key));
  const count = asked.length;
  const report = useRef(onWaiting);
  report.current = onWaiting;
  useLayoutEffect(() => report.current?.(count), [count]);
  // One that can't be answered yet goes to the back instead of holding up the rest.
  const [skipped, setSkipped] = useState<readonly string[]>([]);
  const order = [
    ...asked.filter(({ key }) => !skipped.includes(key)),
    ...skipped.flatMap((key) => asked.filter((item) => item.key === key)),
  ];
  const [top, ...rest] = order;
  // Once every one has had its turn, what the page asks besides these comes next.
  const last = rest.every(({ key }) => skipped.includes(key));
  const more = approvals.hasNextPage || questions.hasNextPage;
  const total = order.length + behind.length;
  const finish = useFinish(total, finishes && !more);
  const card = (key: string): CardPlace => ({
    away: key !== top?.key,
    onLeave: () => setLeft((keys) => [...keys.filter((other) => other !== key), key]),
    onReturn: () => setLeft((keys) => keys.filter((other) => other !== key)),
    place: placeWords(total, more),
    waiting: [
      ...rest.map((item, index) => ({ ...item, ...(index === 0 && { face: itemFace(item) }) })),
      ...behind,
    ],
    actions:
      rest.length || more || onSkipped
        ? [
            {
              id: "next",
              label: "Show the next one",
              icon: "reorder",
              onPress: () => {
                setSkipped((keys) => [...keys.filter((other) => other !== key), key]);
                if (last && !more) onSkipped?.();
                if (approvals.hasNextPage) void approvals.fetchNextPage();
                if (questions.hasNextPage) void questions.fetchNextPage();
              },
            },
          ]
        : [],
  });
  return (
    <>
      {[...(top ? [top] : []), ...waiting.filter(({ key }) => left.includes(key))].map((item) =>
        "question" in item ? (
          <ActionQuestion key={item.key} question={item.question} card={card(item.key)} />
        ) : (
          <ActionReviewCard
            key={item.key}
            reviews={reviews}
            review={item.review}
            readAt={approvals.dataUpdatedAt}
            summaryReady={!approvals.isError && approvals.fetchStatus === "idle"}
            card={card(item.key)}
          />
        ),
      )}
      {finish.showing && <DecisionsDone {...finish} />}
    </>
  );
}
/** What one of these asks, before it is the one in front. */
const itemFace = (item: Approvals["waiting"][number]) =>
  "question" in item ? questionFace(item.question) : reviewFace(item.review);
const questionFace = (question: FinanceQuestion): DecisionFace => ({
  workspace: "finances",
  question: question.prompt,
  detail: financeReimbursementDescription(question),
  reason: unanswerable(question)
    ? "Review the source records with your Finance agent before continuing."
    : question.why,
  yesLabel: "Save answer",
  canYes: false,
  noLabel: null,
});
const reasons = ({ assumptions, rationale }: FinanceActionReview) =>
  [rationale, assumptions.length > 0 && `Assumes: ${assumptions.join(" ")}`]
    .filter(Boolean)
    .join(" ");
const inShort = (why: string) =>
  why.length > shortReason ? `${why.slice(0, shortReason).trimEnd()}…` : why;
const counted = ({ changes }: FinanceActionReview) =>
  `${changes.length} ${changes.length === 1 ? "change" : "changes"}`;
const reviewFace = (review: FinanceActionReview): DecisionFace => {
  const first = review.changes[0]?.summary ?? "";
  return {
    workspace: "finances",
    helper: "From your agent",
    question: reviewTitle(review),
    picture: <ThingPicture icon="agent" workspace="finances" title={first} sub={counted(review)} />,
    detail: `${counted(review)}. ${first}`,
    reason: inShort(reasons(review)),
    yesLabel: "Approve",
    noLabel: "Don’t change",
    effect: "Nothing changes unless you approve.",
  };
};
type CardPlace = {
  /** It was answered and is out of sight. */
  away: boolean;
  onLeave: () => void;
  onReturn: () => void;
  place: string | null;
  waiting: readonly WaitingCard[];
  actions: readonly RowAction[];
};

/** A notification targets its exact row even after another device decides it. */
export function ActionReviews(target: Target = {}) {
  const source = useFinanceApprovals(target);
  const { approvals, questions, targeted, found, settled, waiting } = source;
  const answered = targeted
    ? [
        ...found.questions.map(
          (item) =>
            (item.resolution && `question was already ${item.resolution}`) ||
            (!personCanAnswerFinanceQuestion(item) &&
              "question is your agent’s to answer, so there is nothing for you to do"),
        ),
        ...found.approvals.map(
          ({ status }) => status !== "pending" && `review was already ${status}`,
        ),
      ].filter((words) => !!words)
    : [];
  // Nothing to decide needs no heading, but a read that is still coming or failed says so.
  if (!targeted && settled && !waiting.length && !approvals.isError && !questions.isError)
    return null;
  return (
    <Section title={targeted ? "Requested review" : "Decisions"}>
      {questions.isEnabled && <ReadState query={questions}>{null}</ReadState>}
      {approvals.isEnabled && <ReadState query={approvals}>{null}</ReadState>}
      <FinanceApprovalStack source={source} />
      {answered.map((words) => (
        <Copy secondary key={String(words)}>
          This {words}.
        </Copy>
      ))}
      {settled &&
        !waiting.length &&
        !answered.length &&
        !approvals.isError &&
        !questions.isError && (
          <Copy secondary>This review is unavailable. It may have expired or been replaced.</Copy>
        )}
    </Section>
  );
}

function ActionQuestion({ question, card }: { question: FinanceQuestion; card: CardPlace }) {
  const { owner, api } = useFinance();
  const t = useTheme();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<FinanceAnswerDraft>({});
  const fields = financeAnswerFields(question, draft);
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
  // Nobody should have to type a nested answer, so an optional one is left out.
  const nested = (field: (typeof fields)[number]) =>
    field.type === "object" || field.type === "object_array";
  const value = encodeFinanceAnswer(question, draft, accounts.data?.accounts);
  async function submit() {
    if (!owner || busy.current || !value || !question.revision) return;
    busy.current = true;
    setPending(true);
    let saved = false;
    const id = actionToast("Saving your answer…").loading();
    try {
      const outcome = await api.answerFinanceQuestion(question.id, value, question.revision);
      if (!live.current) return void dismissToast(id);
      if (outcome.status === "pending_review" || outcome.status === "applied") {
        saved = true;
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
        isConflict(error)
          ? "This question changed. Check the current fields before answering."
          : "Couldn’t confirm your answer. Check the latest question before trying again.",
      ).error({ id });
    } finally {
      const fresh = Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finances", owner] }),
        queryClient.invalidateQueries({ queryKey: ["decisions", owner] }),
      ]);
      if (!saved) {
        // It comes back as it is asked now.
        await fresh;
        card.onReturn();
      }
      busy.current = false;
      if (live.current) setPending(false);
    }
  }
  const blocked = unanswerable(question);
  const body = blocked ? null : (
    <SettingsAccentProvider workspace="finances">
      {fields.map((field) => {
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
    </SettingsAccentProvider>
  );
  if (card.away) return null;
  return (
    <View style={{ gap: 12 }}>
      {needsAccounts && <ReadState query={accounts}>{null}</ReadState>}
      <SwipeCard
        place={card.place}
        waiting={card.waiting}
        onLeave={card.onLeave}
        disabled={pending}
        onAnswer={submit}
        face={{
          ...questionFace(question),
          canYes: !blocked && !!value,
          actions: card.actions,
          ...(body && { body }),
        }}
      />
    </View>
  );
}

function ActionReviewCard({
  review: summary,
  reviews,
  readAt,
  summaryReady,
  card,
}: {
  review: FinanceActionReview;
  card: CardPlace;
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
  const active = useMounted();
  const current = useCurrentSession();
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
    let settled = false;
    const id = actionToast(approving ? "Approving…" : "Dismissing…").loading();
    try {
      if (approving) {
        const outcome = await approveCompleteFinanceReview(api, review);
        if (!current()) return void dismissToast(id);
        settled = outcome.status === "applied";
        if (settled) actionToast("Approved and applied").success({ id });
        else if (outcome.status === "needs_input")
          actionToast(
            "Not applied. nohmi needs an answer from you before this change can go ahead.",
          ).info({ id });
        else actionToast("Not applied. This change now needs a new review.").info({ id });
      } else {
        const result = await api.dismissFinanceActionReview(review.id);
        if (!current()) return void dismissToast(id);
        settled = true;
        if (result.status === "dismissed") actionToast("Left as it was").success({ id });
        else
          actionToast(`Nothing was dismissed. This review was already ${result.status}.`).info({
            id,
          });
      }
      const fresh = client.invalidateQueries({ queryKey: ["finances", owner] });
      // Otherwise the fresh reviews say whether it is still asked.
      if (!settled) await fresh;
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
        // It is back in sight while the latest version is read.
        card.onReturn();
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
      if (!settled) card.onReturn();
      busy.current = false;
      if (active.current) setPending(false);
    }
  }

  if (card.away) return null;
  const { changes } = review;
  const why = reasons(review);
  return (
    <View style={{ gap: 12 }}>
      {needed && <ReadState query={manifest}>{null}</ReadState>}
      <SwipeCard
        place={card.place}
        waiting={card.waiting}
        onLeave={card.onLeave}
        disabled={pending || unconfirmed}
        onAnswer={(side) => decide(side === "yes" ? "approve" : "dismiss")}
        face={{
          ...reviewFace(review),
          canYes: !incomplete,
          actions: card.actions,
          // Approve applies every change, so every change can be read first.
          more: changes.length > 1 ? `See all ${counted(review)}` : "See the details",
          body: (
            <Card>
              {inShort(why) !== why && <Copy secondary>{why}</Copy>}
              {changes.map((change, index) => (
                // Summaries are free text and may repeat; their order is the stable identity.
                // biome-ignore lint/suspicious/noArrayIndexKey: the list is never reordered
                <Copy key={index}>{change.summary}</Copy>
              ))}
              {financeEvidenceLabels(review).map((ref) => (
                <Copy key={ref} secondary>
                  {ref}
                </Copy>
              ))}
            </Card>
          ),
        }}
      />
    </View>
  );
}
