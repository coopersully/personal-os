import { Stack, useLocalSearchParams } from "expo-router";
import { editorActionsOptions } from "../../components/editor-header";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import {
  cashflowPage,
  useFinanceWrite,
  useRecurringItem,
  useRecurringItems,
  useRecurringSchedules,
  type WriteCopy,
} from "./cashflow-data";
import {
  cadenceLabel,
  cashflowDate,
  costStatement,
  isObligation,
  latestSchedule,
  type RecurringItem,
  type RecurringKind,
  recurringAmount,
  recurringStatusLabel,
  recurringSummary,
  scheduleState,
  scheduleSummary,
} from "./cashflow-rules";
import { useFinance } from "./data";
import { confirmChoice } from "./goal-confirm";
import { PriceSuggestion } from "./recurring-price";
import { Card, Copy, FinanceRow, FinanceScreen, Metric, ReadState, Section } from "./ui";

type Change = "pause" | "resume" | "cancel";
const changeCopy = (operation: Change, confirming: boolean): WriteCopy => {
  const [loading, done, verb] =
    operation === "pause"
      ? ["Pausing…", "Recurring item paused", "pause"]
      : operation === "cancel"
        ? ["Marking cancelled…", "Recurring item marked cancelled", "cancel"]
        : confirming
          ? ["Confirming…", "Recurring item confirmed", "confirm"]
          : ["Resuming…", "Recurring item resumed", "resume"];
  return {
    loading,
    done,
    conflict: "This item changed elsewhere. Review the latest version before trying again.",
    rejected: `Couldn’t ${verb} this item. Nothing was changed.`,
    unknown: "Couldn’t confirm the item was changed. Check its status before trying again.",
  };
};

/** What a person says when nohmi took ordinary activity for a pattern. */
const wrongGuess = (item: RecurringItem) => {
  const [label, noun] = !isObligation(item)
    ? ["Not income", "income"]
    : item.kind === "savings"
      ? ["Not savings", "savings"]
      : ["Not a bill", "a bill"];
  const copy: WriteCopy = {
    loading: "Saving…",
    done: `No longer expected as ${noun}`,
    conflict: "This item changed elsewhere. Review the latest version before trying again.",
    rejected: "Couldn’t save that. Nothing was changed.",
    unknown: "Couldn’t confirm that was saved. Check its status before trying again.",
  };
  return { label, copy };
};

/** An item's actions: schedule, cost, pause or resume, "Not a bill" on a guess, and cancel. */
function itemActions({
  item,
  kind,
  revising,
  api,
  write,
}: {
  item: RecurringItem;
  kind: RecurringKind;
  revising: boolean;
  api: ReturnType<typeof useFinance>["api"];
  write: ReturnType<typeof useFinanceWrite>;
}): RowAction[] {
  // Disabled while a change is sent and until the item has been re-read after it.
  const busy = write.pending || write.unread || !item.revision;
  const params = { kind, id: item.id };
  const open = item.status === "active" || item.status === "needs_review";
  const change = (
    operation: Change,
    copy = changeCopy(operation, item.status === "needs_review"),
  ) => {
    if (!item.revision) return;
    const input = { operation, itemId: item.id, itemType: kind, expectedRevision: item.revision };
    void write.run(
      input,
      (idempotencyKey) => api.manageFinanceRecurringItem({ ...input, idempotencyKey }),
      copy,
    );
  };
  const actions: RowAction[] = [];
  if (open)
    actions.push({
      id: "schedule",
      label: revising ? "Change schedule" : "Confirm schedule",
      icon: "calendar",
      disabled: busy,
      onPress: () => cashflowPage("schedule", params),
    });
  if (open && isObligation(item) && item.kind !== "savings")
    actions.push({
      id: "cost",
      label: costStatement(item) ? "Change cost" : "Confirm cost",
      icon: "receipt",
      disabled: busy,
      onPress: () => cashflowPage("cost", { id: item.id }),
    });
  if (item.status === "active")
    actions.push({
      id: "pause",
      label: "Pause",
      icon: "clock",
      disabled: busy,
      onPress: () => change("pause"),
    });
  else
    actions.push({
      id: "resume",
      label: item.status === "needs_review" ? "Confirm pattern" : "Resume",
      icon: item.status === "needs_review" ? "check" : "refresh",
      disabled: busy,
      onPress: () => change("resume"),
    });
  // Only nohmi's own guess can be wrong. The answer makes the item the person's, so detection
  // leaves it alone, and it stays in the list where Resume brings it back.
  if (open && item.source === "inferred") {
    const { label, copy } = wrongGuess(item);
    actions.push({
      id: "wrong",
      label,
      icon: "cancel",
      disabled: busy,
      onPress: () => change(kind === "income" ? "pause" : "cancel", copy),
    });
  }
  // A pattern nobody confirmed is not something to cancel yet.
  const unconfirmed = item.status === "needs_review" && item.source === "inferred";
  if (kind === "obligation" && item.status !== "cancelled" && !unconfirmed)
    actions.push({
      id: "cancel",
      label: "Mark cancelled",
      icon: "cancel",
      destructive: true,
      disabled: busy,
      onPress: () =>
        confirmChoice({
          title: `Mark ${item.displayName} cancelled?`,
          message:
            "It stops appearing in upcoming money. This does not cancel anything with the provider.",
          cancel: "Keep",
          accept: "Mark cancelled",
          destructive: true,
          onAccept: () => change("cancel"),
        }),
    });
  return actions;
}

/** The same actions at the top right of the item's own page. */
function ItemActions({
  item,
  kind,
  revising,
}: {
  item: RecurringItem;
  kind: RecurringKind;
  revising: boolean;
}) {
  const t = useTheme();
  const { api } = useFinance();
  const actions = itemActions({ item, kind, revising, api, write: useFinanceWrite() });
  return <Stack.Screen options={editorActionsOptions("Recurring item actions", actions, t)} />;
}

const rowOrder = ["cost", "schedule", "pause", "resume", "wrong", "cancel"];
/**
 * What holding a bill or an income does, for every row of one list. The list runs the change,
 * because a paused item can leave it before the outcome arrives.
 */
export function useRecurringHold() {
  const { api } = useFinance();
  const write = useFinanceWrite();
  const items = useRecurringItems().data?.data;
  const schedules = useRecurringSchedules().data;
  return (kind: RecurringKind, id: string): RowAction[] | undefined => {
    const list: readonly RecurringItem[] | undefined =
      kind === "income" ? items?.income : items?.obligations;
    const item = list?.find((entry) => entry.id === id);
    if (!item) return undefined;
    const revising = !!latestSchedule(schedules, { kind, id });
    const actions = itemActions({ item, kind, revising, api, write });
    return rowOrder.flatMap((name) => actions.find((action) => action.id === name) ?? []);
  };
}

/** One income stream, bill, subscription or savings pattern: its status, schedule and cost. */
export function FinanceRecurringItemScreen() {
  const { kind, id } = useLocalSearchParams<{ kind?: string; id?: string }>();
  const { query, accounts, item, account, kind: itemKind, today } = useRecurringItem(kind, id);
  const open = item?.status === "active" || item?.status === "needs_review";
  const schedules = useRecurringSchedules(!!item);
  const schedule = item ? latestSchedule(schedules.data, { kind: itemKind, id: item.id }) : null;
  const state = item ? scheduleState(schedule, item) : "none";
  const cost = item && isObligation(item) ? costStatement(item) : null;
  return (
    <>
      <Stack.Screen options={{ title: kind === "income" ? "Income" : "Recurring item" }} />
      <ReadState query={query}>
        {item ? (
          <FinanceScreen title={item.displayName}>
            <ItemActions item={item} kind={itemKind} revising={!!schedule} />
            {accounts.isError && <ReadState query={accounts}>{null}</ReadState>}
            <Metric
              label="Expected amount"
              value={recurringAmount(item, accounts.data?.accounts)}
              {...(open ? { hint: recurringSummary(item, today) } : {})}
            />
            {isObligation(item) && <PriceSuggestion item={item} />}
            <Card rows>
              <FinanceRow
                centered
                title="Status"
                value={recurringStatusLabel(item.status)}
                valueTone={item.status === "needs_review" ? "attention" : undefined}
                icon="info"
              />
              {isObligation(item) && (
                <FinanceRow
                  centered
                  title="Kind"
                  value={
                    item.kind === "bill"
                      ? "Bill"
                      : item.kind === "subscription"
                        ? "Subscription"
                        : "Savings"
                  }
                  icon="categoryLayers"
                />
              )}
              <FinanceRow
                centered
                title="Repeats"
                value={cadenceLabel(item.cadence)}
                icon="refresh"
              />
              <FinanceRow
                centered
                title="Last seen"
                value={item.lastObservedDate ? cashflowDate(item.lastObservedDate) : "Not yet"}
                icon="history"
              />
              <FinanceRow
                centered
                title="Account"
                value={account?.name ?? (item.accountId ? "Unavailable" : "None established")}
                icon="finances"
              />
              <FinanceRow
                centered
                title="Found by"
                value={item.source === "user" ? "You" : "Account activity"}
                icon="search"
              />
            </Card>
            <Section title="Schedule">
              <ReadState query={schedules}>
                <Card>
                  {schedule && state === "confirmed" ? (
                    <>
                      <Copy>Schedule confirmed</Copy>
                      <Copy secondary>{scheduleSummary(schedule)}</Copy>
                    </>
                  ) : (
                    <>
                      <Copy>
                        {state === "changed"
                          ? "Schedule needs confirming again"
                          : "Schedule not confirmed"}
                      </Copy>
                      <Copy secondary>
                        {state === "changed"
                          ? `This item changed after its schedule was confirmed, so it no longer produces upcoming dates. ${open ? "Use Change schedule in the actions menu." : "Resume it to change the schedule."}`
                          : "Upcoming dates come only from a schedule you confirm. Until then this item shows its next expected date and stays out of upcoming money."}
                      </Copy>
                    </>
                  )}
                </Card>
              </ReadState>
            </Section>
            {isObligation(item) && item.kind !== "savings" && (
              <Section title="Cost">
                <Card>
                  <Copy>
                    {cost
                      ? `${cost.fixedness === "fixed" ? "Fixed" : "Variable"} cost`
                      : "Cost not confirmed"}
                  </Copy>
                  <Copy secondary>
                    {cost
                      ? `${cost.provenance === "explicit_user" ? "Your statement" : "Recorded by your agent"} as of ${cashflowDate(cost.asOf)}.`
                      : open
                        ? "State whether this payment is fixed or variable with Confirm cost in the actions menu."
                        : "Resume this item to state whether its payment is fixed or variable."}
                  </Copy>
                </Card>
              </Section>
            )}
          </FinanceScreen>
        ) : (
          <FinanceScreen title="Recurring item">
            <Copy secondary>This recurring item is unavailable.</Copy>
          </FinanceScreen>
        )}
      </ReadState>
    </>
  );
}
