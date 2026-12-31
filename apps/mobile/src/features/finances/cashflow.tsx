import type { FinanceRecurringOccurrence } from "@personal-os/domain";
import { addDays, dateIn } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { editorActionsOptions } from "../../components/editor-header";
import { MoreOptions } from "../../components/forms/more-options";
import type { IconName } from "../../components/icons";
import { hasPictures } from "../../components/picture-screen";
import { useTheme } from "../../theme";
import { lookIcon } from "../appearance/record-icon";
import {
  cashflowPage,
  useCashflowAccounts,
  useOccurrences,
  useRecurringItems,
} from "./cashflow-data";
import {
  confirmedWithoutSchedule,
  isObligation,
  namesakeAccount,
  occurrenceStateLabel,
  openOccurrences,
  type RecurringItem,
  type RecurringKind,
  recurringAmount,
  recurringStatusLabel,
  recurringSummary,
  splitItems,
} from "./cashflow-rules";
import { useCategoryIcon } from "./category-look";
import { MoneyCreateWaiting } from "./create-page";
import { useFinance, useFinanceRead, useUpcoming } from "./data";
import { NewBill } from "./new-bill";
import { FinanceOccurrenceMatch, FinanceOccurrenceScreen } from "./occurrence";
import {
  expectedAmount,
  financeLabel,
  formatLocalDate,
  formatMoney,
  upcomingScope,
} from "./presentation";
import { FinanceRecurringCost } from "./recurring-cost-editor";
import { FinanceRecurringItemScreen, useRecurringHold } from "./recurring-item";
import { FinanceRecurringScheduleEditor } from "./recurring-schedule-editor";
import { FinanceScenarios } from "./scenarios";
import { AddBillStep } from "./setup-add-bill";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";
import { upcomingCategory, useUpcomingCategories } from "./upcoming-category";

const page = cashflowPage;
const openOccurrence = (item: FinanceRecurringOccurrence, range: { from: string; to: string }) =>
  page("occurrence", { key: item.key, ...range });

/**
 * Plan › Cash flow: the outlook of expected income and bills, and the way into income, bills
 * and subscriptions, recent expected items and scenarios.
 */
export function FinanceCashflow() {
  const { timezone } = useFinance();
  const query = useUpcoming();
  const range = timezone ? upcomingScope(timezone) : null;
  const categories = useUpcomingCategories(
    !!query.data?.occurrences.some((item) => item.source?.kind === "obligation"),
  );
  const occurrences = openOccurrences(query.data?.occurrences);
  const recurring = useRecurringItems();
  const accounts = useCashflowAccounts();
  const itemIcon = useItemIcon();
  const { next, unscheduled } = confirmedWithoutSchedule(query.data, recurring.data?.data, range);
  const hold = useRecurringHold();
  const rows = [
    ...occurrences.map((item) => ({
      date: item.localDate,
      row: (
        <FinanceRow
          key={item.key}
          title={item.displayName}
          subtitle={`${formatLocalDate(item.localDate)} · ${upcomingCategory(item, categories.data).label} · ${financeLabel(item.matchState)}`}
          value={expectedAmount(item)}
          valueTone={item.remainingExpectedCents == null ? "attention" : undefined}
          icon={upcomingCategory(item, categories.data).icon}
          onPress={range ? () => openOccurrence(item, range) : undefined}
          hold={hold(item.source.kind, item.source.id)}
        />
      ),
    })),
    ...next.map(({ kind, item, date }) => ({
      date,
      row: (
        <FinanceRow
          key={`${kind}:${item.id}`}
          title={item.displayName}
          // This list holds only dates still to come.
          subtitle={[
            recurringSummary(item, null),
            namesakeAccount(
              item,
              next.map((other) => other.item),
              accounts.data?.accounts,
            ),
          ]
            .filter(Boolean)
            .join(" · ")}
          value={`${kind === "income" ? "" : "−"}${recurringAmount(item, accounts.data?.accounts)}`}
          icon={itemIcon(item)}
          onPress={() => page("item", { kind, id: item.id })}
          hold={hold(kind, item.id)}
        />
      ),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <>
      <ReadState query={query}>
        {categories.isError && <ReadState query={categories}>{null}</ReadState>}
        {recurring.isError && <ReadState query={recurring}>{null}</ReadState>}
        {!!next.length && accounts.isError && <ReadState query={accounts}>{null}</ReadState>}
        <Copy secondary>Income and bills expected in the next 30 days.</Copy>
        <Card>
          {rows.length ? (
            rows.map(({ row }) => row)
          ) : (
            <Copy secondary>No scheduled income or bills in the next 30 days.</Copy>
          )}
        </Card>
        {!!recurring.data && !!unscheduled && (
          <Copy secondary>
            {unscheduled === 1
              ? "1 bill or paycheck isn’t here because its next date isn’t known."
              : `${unscheduled} bills and paychecks aren’t here because their next dates aren’t known.`}
          </Copy>
        )}
      </ReadState>
      <Section title="Recurring">
        <Card rows>
          <FinanceRow
            centered
            title="Income"
            icon="categoryDollar"
            onPress={() => page("income")}
          />
          <FinanceRow
            centered
            title="Bills & subscriptions"
            icon="wallet"
            onPress={() => page("bills")}
          />
          <FinanceRow
            centered
            title="Recent expected items"
            icon="history"
            onPress={() => page("recent")}
          />
          <FinanceRow centered title="Scenarios" icon="views" onPress={() => page("scenarios")} />
        </Card>
      </Section>
    </>
  );
}

const kindIcons: Record<string, IconName> = {
  bill: "wallet",
  subscription: "receipt",
  savings: "finances",
};
/** A bill's own name picks its icon, as a category's name does; its kind decides the rest. */
function useItemIcon() {
  const categoryIcon = useCategoryIcon();
  return (item: RecurringItem): IconName => {
    if (!isObligation(item)) return "categoryDollar";
    const named = categoryIcon(item.displayName);
    return lookIcon(
      { icon: null, color: null, description: null },
      item.displayName,
      named === "categoryTags" ? (kindIcons[item.kind] ?? "wallet") : named,
    );
  };
}

function ItemRows({ items, kind }: { items: readonly RecurringItem[]; kind: RecurringKind }) {
  const accounts = useCashflowAccounts();
  const icon = useItemIcon();
  const hold = useRecurringHold();
  const { timezone } = useFinance();
  const today = timezone ? dateIn(timezone) : null;
  return (
    <Card rows>
      {accounts.isError && <ReadState query={accounts}>{null}</ReadState>}
      {items.map((item) => (
        <FinanceRow
          key={item.id}
          title={item.displayName}
          subtitle={[
            recurringStatusLabel(item.status),
            recurringSummary(item, today),
            namesakeAccount(item, items, accounts.data?.accounts),
          ]
            .filter(Boolean)
            .join(" · ")}
          value={recurringAmount(item, accounts.data?.accounts)}
          valueTone={item.status === "needs_review" ? "attention" : undefined}
          icon={icon(item)}
          onPress={() => page("item", { kind, id: item.id })}
          hold={hold(kind, item.id)}
        />
      ))}
    </Card>
  );
}

/** Paused and cancelled items, one tap away, or in sight when there is nothing else to show. */
function ClosedItems({
  items,
  kind,
  alone,
}: {
  items: readonly RecurringItem[];
  kind: RecurringKind;
  alone: boolean;
}) {
  if (!items.length) return null;
  const title = kind === "income" ? "Paused" : "Paused and cancelled";
  return (
    <MoreOptions label={`${title} (${items.length})`} open={alone}>
      <Section title={title}>
        <ItemRows items={items} kind={kind} />
      </Section>
    </MoreOptions>
  );
}

function IncomePage() {
  const query = useRecurringItems();
  const income = query.data?.data.income ?? [];
  const { open, closed } = splitItems(income);
  return (
    <FinanceScreen title="Income">
      <Copy secondary>
        Each row is a pattern of deposits and where it stands: needing confirmation, active or
        paused. Transfers and reimbursements belong to their original activity.
      </Copy>
      <ReadState query={query}>
        {income.length ? (
          <>
            {!!open.length && <ItemRows items={open} kind="income" />}
            <ClosedItems items={closed} kind="income" alone={!open.length} />
          </>
        ) : (
          <Card>
            <Copy>No income patterns yet</Copy>
            <Copy secondary>Income appears when there is enough account history.</Copy>
          </Card>
        )}
      </ReadState>
    </FinanceScreen>
  );
}

const billGroups = [
  { kind: "bill", title: "Bills" },
  { kind: "subscription", title: "Subscriptions" },
  { kind: "savings", title: "Savings" },
] as const;
function BillsPage() {
  const query = useRecurringItems();
  const t = useTheme();
  const obligations = query.data?.data.obligations ?? [];
  const { open, closed } = splitItems(obligations);
  const add = () => page("add-bill");
  return (
    <FinanceScreen title="Bills & subscriptions">
      <Stack.Screen
        options={editorActionsOptions(
          "Bill actions",
          [{ id: "add", label: "Add a bill", icon: "add", onPress: add }],
          t,
        )}
      />
      <Copy secondary>
        Changing a pattern updates its next expected record. It does not cancel a subscription or
        change a payment with its provider.
      </Copy>
      <ReadState query={query}>
        {obligations.length ? (
          <>
            {billGroups.map((group) => {
              const items = open.filter((item) => item.kind === group.kind);
              return items.length ? (
                <Section key={group.kind} title={group.title}>
                  <ItemRows items={items} kind="obligation" />
                </Section>
              ) : null;
            })}
            <ClosedItems items={closed} kind="obligation" alone={!open.length} />
          </>
        ) : (
          <Card>
            <Copy>No bills or subscriptions yet</Copy>
            <Copy secondary>
              Recurring activity appears when there is enough account history. You can also add a
              bill from one of your charges.
            </Copy>
          </Card>
        )}
      </ReadState>
    </FinanceScreen>
  );
}

/** Adds a bill from one of the person's own charges, with the same step setup uses. */
function AddBillPage() {
  const { owner, timezone } = useFinance();
  const client = useQueryClient();
  const accounts = useCashflowAccounts();
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories());
  const linked = accounts.data?.accounts.filter((account) => account.provider === "plaid") ?? [];
  // Undo can finish after this page has closed, so the lists are re-read through the client.
  const refresh = () => void client.invalidateQueries({ queryKey: ["finances", owner] });
  if (hasPictures && timezone && linked.length)
    return <NewBill asOf={dateIn(timezone)} accounts={linked} />;
  if (timezone && linked.length)
    return (
      <AddBillStep
        common={{ step: 0, back: router.back, backLabel: "Back", secondaryLabel: "Cancel" }}
        asOf={dateIn(timezone)}
        synced={new Set(linked.map((account) => account.id))}
        categories={categories.data ?? []}
        added={() => {
          refresh();
          router.back();
        }}
        refresh={refresh}
        cancel={() => router.back()}
      />
    );
  const link = (
    <ReadState query={{ ...accounts, configurationMissing: !timezone }}>
      <Card>
        <Copy>Link a bank or card first</Copy>
        <Copy secondary>nohmi adds a bill from a charge in one of your linked accounts.</Copy>
      </Card>
      <Card rows>
        <FinanceRow
          centered
          title="Open Accounts"
          icon="finances"
          onPress={() => router.navigate("/finances/accounts")}
        />
      </Card>
    </ReadState>
  );
  return hasPictures ? (
    <MoneyCreateWaiting title="New bill" onClose={() => router.back()}>
      {link}
    </MoneyCreateWaiting>
  ) : (
    <FinanceScreen title="Add a bill">{link}</FinanceScreen>
  );
}

/** The last 30 days of expected items: where a posted transaction can be matched. */
function RecentPage() {
  const { timezone } = useFinance();
  const today = timezone ? dateIn(timezone) : null;
  const range = today ? { from: addDays(today, -30), to: today } : null;
  const query = useOccurrences(range);
  const occurrences = [...(query.data?.occurrences ?? [])].sort(
    (a, b) => b.localDate.localeCompare(a.localDate) || a.key.localeCompare(b.key),
  );
  return (
    <FinanceScreen title="Recent expected items">
      <Copy secondary>
        Expected income and bills from the last 30 days, from schedules you confirmed. Open one to
        match it to a posted transaction or to reverse a match.
      </Copy>
      {!timezone && <Copy>Set your account timezone in Settings to see dated items.</Copy>}
      <ReadState query={{ ...query, configurationMissing: !timezone }}>
        {occurrences.length ? (
          <Card rows>
            {occurrences.map((item) => (
              <FinanceRow
                key={item.key}
                title={item.displayName}
                subtitle={`${formatLocalDate(item.localDate)} · ${occurrenceStateLabel(item.matchState)}${item.inCurrentSchedule ? "" : " · Earlier schedule"}`}
                value={
                  item.expectedAmountCents == null
                    ? "Unavailable"
                    : formatMoney(item.expectedAmountCents / 100, item.currencyCode)
                }
                icon={item.source.kind === "income" ? "categoryDollar" : "wallet"}
                onPress={range ? () => openOccurrence(item, range) : undefined}
              />
            ))}
          </Card>
        ) : (
          <Card>
            <Copy secondary>No expected items in the last 30 days.</Copy>
          </Card>
        )}
        {!!query.data?.unavailableSources.length && (
          <Copy secondary>
            {query.data.unavailableSources.length} sources need schedule confirmation before they
            can appear here.
          </Copy>
        )}
      </ReadState>
    </FinanceScreen>
  );
}

/** One route for every Cash flow page; `view` names the page. */
export function FinanceCashflowRoute() {
  const { view } = useLocalSearchParams<{ view?: string }>();
  switch (view) {
    case "item":
      return <FinanceRecurringItemScreen />;
    case "schedule":
      return <FinanceRecurringScheduleEditor />;
    case "cost":
      return <FinanceRecurringCost />;
    case "occurrence":
      return <FinanceOccurrenceScreen />;
    case "match":
      return <FinanceOccurrenceMatch />;
    case "scenarios":
      return <FinanceScenarios />;
    case "add-bill":
      return (
        <>
          {!hasPictures && <Stack.Screen options={{ title: "" }} />}
          <AddBillPage />
        </>
      );
    default:
      return (
        <>
          {/* Each page names itself in its heading, so the bar carries only Back. */}
          <Stack.Screen options={{ title: "" }} />
          {view === "income" ? (
            <IncomePage />
          ) : view === "bills" ? (
            <BillsPage />
          ) : view === "recent" ? (
            <RecentPage />
          ) : (
            <FinanceScreen title="Cash flow">
              <Copy secondary>This page is unavailable.</Copy>
            </FinanceScreen>
          )}
        </>
      );
  }
}
