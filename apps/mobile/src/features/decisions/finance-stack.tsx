import {
  answerFinanceDecision,
  composeWorkspaceDecisions,
  type FinanceDecision,
  readFinanceDecisions,
  undoFinanceDecision,
  workspaceDecisionKey,
} from "@personal-os/api-client/decisions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { CardActionsDropdown } from "../../components/dashboard-ui";
import { useTheme } from "../../theme";
import { useFinance } from "../finances/data";
import { formatMoney } from "../finances/presentation";
import { ReadState } from "../finances/ui";
import { type DecisionResult, DecisionStack, type StackDecision } from "./decision-stack";
import { FinanceChoiceEditor } from "./finance-choice-editor";
import { decisionSourceFailure, sourceSettled } from "./source-feedback";

/**
 * Finance's category decisions as one swipe stack. It reads and answers through the same queries
 * and API as the cross-workspace queue, so both surfaces agree on the count and the top card.
 * Undo is offered only while the server recorded an exact inverse for the answer.
 */
export function FinanceDecisionStack() {
  const { owner } = useFinance();
  return <FinanceStack key={owner} />;
}

function FinanceStack() {
  const { api, owner } = useFinance();
  const client = useQueryClient(),
    t = useTheme();
  const settings = {
    enabled: Boolean(owner),
    refetchInterval: 15_000,
    meta: { scopedReadFeedback: true },
  };
  const finance = useQuery({
    ...settings,
    queryKey: ["decisions", owner, "finances"],
    queryFn: () => readFinanceDecisions(api),
  });
  const deferrals = useQuery({
    ...settings,
    staleTime: 15_000,
    queryKey: ["decisions", owner, "deferred"],
    queryFn: () => api.listDecisionDeferrals(),
  });
  const failure = decisionSourceFailure([{ workspace: "finances", ...finance }]);
  useEffect(() => {
    if (!failure.signature) {
      dismissToast(`decisions-sources-${owner}`);
      return;
    }
    actionToast(failure.message).error({
      id: `decisions-sources-${owner}`,
      ...(failure.retryable.length
        ? { action: { label: "Retry", onClick: () => void finance.refetch() } }
        : {}),
    });
  }, [owner, failure.signature, failure.message, failure.retryable.length, finance.refetch]);
  const scope = useRef(owner);
  useEffect(() => {
    scope.current = owner;
    return () => {
      scope.current = undefined;
    };
  }, [owner]);
  async function refresh() {
    if (typeof BroadcastChannel === "function") {
      const channel = new BroadcastChannel("personal-os.decisions");
      channel.postMessage(owner);
      channel.close();
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
    ]);
  }
  const [deferring, setDeferring] = useState(false);
  async function defer(review: FinanceDecision) {
    if (deferring || !deferrals.data) return;
    setDeferring(true);
    const id = actionToast("Scheduling reminder…").loading();
    try {
      await api.deferWorkspaceDecision({
        workspace: "finances",
        id: review.id,
        revision: review.revision,
        date: deferrals.data.date,
      });
      await refresh();
      actionToast("Hidden until tomorrow").success({ id });
    } catch {
      actionToast("Couldn’t confirm the reminder. Refresh and try again.").error({ id });
      void refresh();
    } finally {
      setDeferring(false);
    }
  }
  const rows = composeWorkspaceDecisions({
    finance: finance.data,
    deferred: deferrals.data?.deferred,
  }).flatMap((row) => (row.workspace === "finances" && "review" in row ? [row] : []));
  const decisions = rows.map((row): StackDecision & { review: FinanceDecision } => {
    const { review } = row;
    const tx = review.transaction;
    return {
      key: JSON.stringify([owner, workspaceDecisionKey(row), tx.revision]),
      workspace: "finances",
      question: `Use ${review.category}?`,
      detail: `${tx.merchant} · ${formatMoney(tx.amount, tx.currencyCode)}`,
      reason: review.proposal.type === "classify_transaction" ? review.proposal.meaning : undefined,
      body: (
        <View style={{ gap: 4 }}>
          <Text style={{ color: t.secondary }}>
            {tx.accountName} · {tx.date}
          </Text>
          {review.note && <Text style={{ color: t.secondary }}>Your note · {review.note}</Text>}
          <FinanceChoiceEditor review={review} refresh={refresh} />
        </View>
      ),
      menu: (
        <CardActionsDropdown
          label="More decision actions"
          actions={[
            {
              id: "tomorrow",
              label: "Remind me tomorrow",
              icon: "clock",
              disabled: deferring,
              onPress: () => void defer(review),
            },
          ]}
        />
      ),
      yesLabel: "Accept",
      noLabel: "Decline",
      review,
    };
  });
  async function decide(
    { review }: { review: FinanceDecision },
    side: "yes" | "no",
  ): Promise<DecisionResult> {
    const started = owner;
    const { outcome, undoRevision } = await answerFinanceDecision(
      api,
      review,
      side === "yes" ? "accept" : "decline",
    );
    if (scope.current !== started) return { outcome: "abandoned" };
    await refresh();
    if (outcome !== "applied") return { outcome };
    return {
      outcome,
      title: side === "yes" ? "Category accepted" : "Proposal declined",
      undo: undoRevision
        ? async () => {
            const undone = await undoFinanceDecision(api, review.id, undoRevision);
            if (scope.current === started) await refresh();
            return undone;
          }
        : undefined,
    };
  }
  const empty = !rows.length && deferrals.isSuccess && sourceSettled(finance);
  return (
    <ReadState query={{ ...deferrals, feedbackKey: `decisions-deferred-${owner}` }}>
      <View style={{ gap: 8 }}>
        <DecisionStack decisions={decisions} decide={decide} />
        {empty && <Text style={{ color: t.secondary, padding: 8 }}>No decisions waiting.</Text>}
      </View>
    </ReadState>
  );
}
