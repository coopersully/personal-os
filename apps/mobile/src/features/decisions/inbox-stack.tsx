import {
  applyScheduleDecision,
  composeWorkspaceDecisions,
  readFinanceDecisions,
  undoScheduleDecision,
  type WorkspaceDecision,
  workspaceDecisionKey,
} from "@personal-os/api-client/decisions";
import type { WorkspaceDecisionRef } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { CardActionsDropdown } from "../../components/dashboard-ui";
import { dayAndTimeInSentence } from "../../components/when";
import { useShown, useShownInterval } from "../../navigation/shown";
import { useTheme } from "../../theme";
import { useFinance } from "../finances/data";
import { ReadState } from "../finances/ui";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "./decision-stack";
import { decideFinanceCard, type FinanceCard, useFinanceCards } from "./finance-cards";
import { decidePaydayCard, type PaydayCard, paydayCards } from "./payday-cards";
import { scheduleAnswers } from "./schedule-answers";
import { type DecisionSource, decisionSourceFailure, sourceSettled } from "./source-feedback";

type ScheduleRow = Extract<WorkspaceDecision, { schedule: unknown }>;
type InboxCard = FinanceCard | PaydayCard | (StackDecision & { row: ScheduleRow });
/** The workspaces whose choices one swipe can answer. Mail's need its own editor. */
export type InboxWorkspace = "calendar" | "tasks" | "finances";

const at = (value: string, timeZone: string) => dayAndTimeInSentence(value, Date.now(), timeZone);

function scheduleCard(owner: string | undefined, row: ScheduleRow) {
  const { schedule } = row;
  const move = row.workspace === "calendar";
  return {
    key: JSON.stringify([owner, workspaceDecisionKey(row)]),
    workspace: row.workspace,
    question: schedule.title,
    detail: `${move ? "Move to" : "Schedule for"} ${at(schedule.scheduledAt, schedule.timezone)}?`,
    reason: schedule.reason,
    body: schedule.previousAt ? (
      <CurrentTime value={at(schedule.previousAt, schedule.timezone)} />
    ) : undefined,
    ...scheduleAnswers(row.workspace),
    row,
  };
}
function CurrentTime({ value }: { value: string }) {
  return <Text style={{ color: useTheme().secondary }}>Currently {value}</Text>;
}

type Props = {
  workspaces: readonly InboxWorkspace[];
  /** Shown only while something waits, and dropped with the last card. */
  heading?: string;
  /** What to say when nothing waits; omit it to show nothing at all. */
  empty?: string;
  /** How many cards wait, once every source has answered or as soon as there is one. */
  onWaiting?: (count: number) => void;
};

/**
 * One stack over several workspaces' choices. It reads, ranks and answers through the same
 * queries and owner APIs as Reviews, so every surface agrees on the count and the top card.
 */
export function InboxStack(props: Props) {
  const { owner } = useFinance();
  return <Inbox key={owner} {...props} />;
}

function Inbox({ workspaces, heading, empty, onWaiting }: Props) {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const often = useShownInterval(15_000);
  const seldom = useShownInterval(60_000);
  const reads = (workspace: InboxWorkspace) => ({
    enabled: Boolean(owner) && workspaces.includes(workspace),
    refetchInterval: often,
    meta: { scopedReadFeedback: true },
    queryKey: ["decisions", owner, workspace],
  });
  const finances = useQuery({
    ...reads("finances"),
    queryFn: () => readFinanceDecisions(api),
  });
  // A paycheck lands at most every few days, so its questions are read less often.
  const payday = useQuery({
    ...reads("finances"),
    refetchInterval: seldom,
    queryKey: ["decisions", owner, "payday"],
    queryFn: () => api.getFinancePayday(),
  });
  const calendar = useQuery({
    ...reads("calendar"),
    queryFn: () => api.listScheduleProposals("calendar"),
  });
  const tasks = useQuery({
    ...reads("tasks"),
    queryFn: () => api.listScheduleProposals("tasks"),
  });
  const deferrals = useQuery({
    enabled: Boolean(owner),
    refetchInterval: often,
    staleTime: 15_000,
    meta: { scopedReadFeedback: true },
    queryKey: ["decisions", owner, "deferred"],
    queryFn: () => api.listDecisionDeferrals(),
  });
  // Finances asks from two reads; one failure speaks for the workspace, and Retry asks both.
  const queries = {
    calendar: [calendar],
    tasks: [tasks],
    finances: [finances, payday],
  };
  const failure = decisionSourceFailure(
    workspaces.map((workspace) => ({
      workspace,
      ...(queries[workspace].find((query) => query.isError) ?? queries[workspace][0]),
    })) as DecisionSource[],
  );
  const retry = useRef<() => void>(() => {});
  retry.current = () => {
    for (const workspace of failure.retryable)
      for (const query of queries[workspace]) void query.refetch();
  };
  // Only the page on screen says what failed. Opened again, it says so then.
  const shown = useShown();
  useEffect(() => {
    if (!shown) return;
    const id = `decisions-sources-${owner}`;
    if (!failure.signature) return void dismissToast(id);
    if (failure.announced) return;
    actionToast(failure.message).problem({
      id,
      ...(failure.retryable.length
        ? { action: { label: "Retry", onClick: () => retry.current() } }
        : {}),
    });
  }, [
    owner,
    failure.signature,
    failure.announced,
    failure.message,
    failure.retryable.length,
    shown,
  ]);
  // Not tied to this mount: a chart can close over an answer that is still being saved, and its
  // result, the rest of its batch and its Undo must survive that.
  const current = currentSession;
  async function refresh() {
    if (typeof BroadcastChannel === "function") {
      const channel = new BroadcastChannel("personal-os.decisions");
      channel.postMessage(owner);
      channel.close();
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["today", owner] }),
      ...(workspaces.includes("finances")
        ? [client.invalidateQueries({ queryKey: ["finances", owner] })]
        : []),
      ...(workspaces.includes("calendar")
        ? [client.invalidateQueries({ queryKey: ["calendar", owner] })]
        : []),
      ...(workspaces.includes("tasks") ? [client.invalidateQueries({ queryKey: ["tasks"] })] : []),
    ]);
  }
  const [deferring, setDeferring] = useState(false);
  async function defer(refs: WorkspaceDecisionRef[]) {
    const date = deferrals.data?.date;
    if (deferring || !date) return;
    setDeferring(true);
    const id = actionToast("Scheduling reminder…").loading();
    try {
      for (const { workspace, id, revision } of refs)
        await api.deferWorkspaceDecision({ workspace, id, revision, date });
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
    // Shown together with payday: the card being read keeps its place, so whichever read finished
    // first would otherwise end up on top.
    finance: workspaces.includes("finances") && !payday.isPending ? finances.data : undefined,
    calendar: workspaces.includes("calendar") ? calendar.data : undefined,
    tasks: workspaces.includes("tasks") ? tasks.data : undefined,
    deferred: deferrals.data?.deferred,
  });
  const financeCards = useFinanceCards({
    owner,
    reviews: rows.flatMap((row) => ("review" in row ? [row.review] : [])),
    refresh,
  });
  const cards = rows.flatMap((row): InboxCard[] => {
    if ("schedule" in row) return [scheduleCard(owner, row)];
    // A batch takes the place of its first record.
    return financeCards.filter((card) => "review" in row && card.reviews[0] === row.review);
  });
  // What this paycheck is for comes before how past spending is filed.
  const filing = cards.findIndex((card) => "reviews" in card);
  cards.splice(
    filing < 0 ? cards.length : filing,
    0,
    ...(workspaces.includes("finances") && !finances.isPending
      ? paydayCards(owner, payday.data)
      : []),
  );
  const decisions = cards.map((card) => ({
    ...card,
    // A payday question can't be put off: it closes by itself when the next paycheck arrives.
    menu:
      "payday" in card ? undefined : (
        <CardActionsDropdown
          label="More decision actions"
          actions={[
            {
              id: "tomorrow",
              label: "Remind me tomorrow",
              icon: "clock",
              disabled: deferring,
              onPress: () =>
                void defer(
                  "row" in card
                    ? [card.row]
                    : card.included.map(({ id, revision }) => ({
                        workspace: "finances",
                        id,
                        revision,
                      })),
                ),
            },
          ]}
        />
      ),
  }));

  async function decide(card: InboxCard, side: DecisionSide): Promise<DecisionResult> {
    if ("payday" in card) return decidePaydayCard(card, side, { api, current, refresh });
    if (!("row" in card)) return decideFinanceCard(card, side, { api, current, refresh });
    const outcome = await applyScheduleDecision(
      api,
      card.row,
      side === "yes" ? "accept" : "decline",
    );
    if (!current()) return { outcome: "abandoned" };
    await refresh();
    if (!current()) return { outcome: "abandoned" };
    if (outcome !== "applied") return { outcome };
    return {
      outcome,
      title: side === "yes" ? "Schedule updated" : "Proposal declined",
      undo: async () => {
        const undone = await undoScheduleDecision(api, card.row);
        if (current()) await refresh();
        return undone;
      },
    };
  }

  const settled =
    !cards.length &&
    deferrals.isSuccess &&
    workspaces.every((workspace) => queries[workspace].every(sourceSettled));
  const waiting = decisions.length || (settled ? 0 : undefined);
  useEffect(() => {
    if (waiting !== undefined) onWaiting?.(waiting);
  }, [waiting, onWaiting]);
  const stack = (
    // Kept mounted when the last card leaves, so its Undo still works.
    <View style={decisions.length || (settled && empty) ? { gap: 8 } : { display: "none" }}>
      {!!heading && decisions.length > 0 && (
        <Text accessibilityRole="header" style={{ color: t.secondary, fontSize: 13 }}>
          {decisions.length > 1 ? `${heading} · 1 of ${decisions.length}` : heading}
        </Text>
      )}
      <DecisionStack
        decisions={decisions}
        decide={decide}
        current={current}
        {...(heading ? { count: null } : {})}
      />
      {settled && !!empty && <Text style={{ color: t.secondary, padding: 8 }}>{empty}</Text>}
    </View>
  );
  // Without copy for the empty state the stack is a guest on another screen: it adds no
  // loading or failure state of its own beyond the source error above.
  if (!empty) return stack;
  return (
    <ReadState query={{ ...deferrals, feedbackKey: `decisions-deferred-${owner}` }}>
      {stack}
    </ReadState>
  );
}
