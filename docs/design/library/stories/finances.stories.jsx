import React, { useState } from "react";
import { useLocation } from "react-router-dom";
import {
  ResponsiveDialogContent as Content,
  ResponsiveDialog as Dialog,
  ResponsiveDialogTitle as Title,
} from "@/components/responsive-dialog";
import { AccountDuplicateDialog } from "@/features/finances/account-duplicate-dialog";
import { AccountScopeDialog } from "@/features/finances/account-scope-dialog";
import { FinanceActivityEntry } from "@/features/finances/activity-entry";
import { AutomationVerification } from "@/features/finances/automation-verification";
import { BalanceBasisForm } from "@/features/finances/balance-basis-form";
import { FinanceBudgetBucketManager } from "@/features/finances/bucket-manager";
import { BudgetPaceGraph } from "@/features/finances/budget-pace-graph";
import {
  FinanceBulkCategorization,
  useFinanceBulkSelection,
} from "@/features/finances/bulk-categorization";
import { FinanceCashflowAgenda } from "@/features/finances/cashflow-agenda";
import { CashflowOccurrenceItem } from "@/features/finances/cashflow-planning-views";
import { FinanceCategoryDialog } from "@/features/finances/category-dialog";
import { FinanceConversationThread } from "@/features/finances/conversation-thread";
import { FinancialAccountCard } from "@/features/finances/financial-account-card";
import { GoalProgressConfirmation } from "@/features/finances/goal-progress-confirmation";
import { FinanceSidebarNavigation, financeSectionFromPath } from "@/features/finances/navigation";
import { OccurrenceMatchDialog } from "@/features/finances/occurrence-match-dialog";
import { PaydayView } from "@/features/finances/payday-view";
import { FinancePeriodReviewPage } from "@/features/finances/period-review-page";
import { PlaidConnectButton } from "@/features/finances/plaid-connect";
import { FinancePlanEditor } from "@/features/finances/plan-editor";
import { FinancePositionMaterial } from "@/features/finances/position-material";
import { FinancePrerequisiteScreen } from "@/features/finances/prerequisite-screen";
import { RecurringCostSection } from "@/features/finances/recurring-cost-section";
import { FinanceReimbursementList } from "@/features/finances/reimbursement-list";
import { FinanceAgentReviewQueue } from "@/features/finances/review-queue";
import { FinanceScenarioComparison } from "@/features/finances/scenario-comparison";
import { SpendingBubbles } from "@/features/finances/spending-bubbles";
import { SpendingDetail } from "@/features/finances/spending-detail";
import { FinanceSpendingRhythm } from "@/features/finances/spending-rhythm";
import { SpendingSummary, SpendingSummaryBreakdown } from "@/features/finances/spending-summary";
import { FinanceSpendingTrends } from "@/features/finances/spending-trends";
import { TransactionBreakdownDialog } from "@/features/finances/transaction-breakdown-dialog";
import { TransactionSummary } from "@/features/finances/transaction-summary";
import f from "./finance-fixtures.json";
import { Reopen } from "./host";
export default { title: "Workspaces/Finances" };
const { account, transaction, categories, goal, obligation } = f;
const noop = () => {};
const scope = {
  ...f.spending.snapshot.scope,
  accountIds: [account.id],
  categoryIds: ["books", "food"],
};
const purchases = [
  [1, 1200, "food"],
  [4, 800, "food"],
  [8, 2400, "books"],
  [12, 1800, "food"],
  [15, 1400, "food"],
].map(([day, netCents, categoryId]) => ({
  id: "purchase-" + day,
  transactionId: "transaction-" + day,
  allocationId: null,
  categoryId,
  accountId: account.id,
  date: "2026-03-" + String(day).padStart(2, "0"),
  pending: false,
  currencyCode: "USD",
  netCents,
  grossCents: netCents,
  reimbursementAdjustmentCents: 0,
  reimbursementOutstandingCents: 0,
  reimbursementIds: [],
  refundAdjustmentCents: 0,
}));
function detail(rows, from = scope.from, through = scope.through) {
  return {
    scope: { ...scope, from, through },
    transactionIds: rows.map((row) => row.transactionId),
    contributionIds: rows.map((row) => row.id),
  };
}
const groups = [
  ["books", "Books"],
  ["food", "Groceries"],
].map(([id, label]) => {
  const rows = purchases.filter((row) => row.categoryId === id);
  const total = rows.reduce((sum, row) => sum + row.netCents, 0);
  return {
    kind: "category",
    id,
    label,
    netCents: total,
    grossCents: total,
    positiveAreaCents: total,
    categories: [],
    drillDown: detail(rows),
  };
});
const bins = Array.from({ length: 31 }, (_, i) => {
  const date = "2026-03-" + String(i + 1).padStart(2, "0");
  const rows = purchases.filter((row) => row.date === date);
  const total = rows.reduce((sum, row) => sum + row.netCents, 0);
  return {
    ...f.spending.snapshot.bins[0],
    date,
    netCents: total,
    positiveAreaCents: total,
    future: i >= 15,
    drillDown: detail(rows, date, date),
  };
});
const spending = {
  ...f.spending,
  groups,
  positiveAreaCents: 7600,
  transactions: purchases.map((row) => ({
    ...transaction,
    id: row.transactionId,
    date: row.date,
    categoryId: row.categoryId,
    accountId: account.id,
    merchant: row.categoryId === "books" ? "Northside Books" : "Corner Market",
    amount: row.netCents / 100,
  })),
  snapshot: {
    ...f.spending.snapshot,
    scope,
    contributions: purchases,
    netCents: 7600,
    positiveAreaCents: 7600,
    bins,
  },
};
export const Account = {
  render: ({ debt = false }) => (
    <FinancialAccountCard
      account={
        debt
          ? { ...account, kind: "debt", name: "Studio credit card", providerSubtype: "credit card" }
          : account
      }
    />
  ),
};
export const CreditAccount = { ...Account, args: { debt: true } };
export const Transaction = {
  render: ({ pending = false }) => <TransactionSummary transaction={{ ...transaction, pending }} />,
};
export const PendingTransaction = { ...Transaction, args: { pending: true } };
export const Breakdown = {
  render: () => (
    <Reopen label="transaction breakdown">
      {(close) => (
        <TransactionBreakdownDialog
          categories={categories}
          transaction={transaction}
          open
          onOpenChange={(v) => !v && close()}
        />
      )}
    </Reopen>
  ),
};
function PaceDemo({ empty = false }) {
  const [period, set] = useState("week");
  return (
    <BudgetPaceGraph
      period={period}
      onPeriodChange={set}
      data={{
        period,
        asOf: "2026-12-04",
        cells: empty
          ? []
          : [40, 100, 115, 80].map((spent, i) => ({
              date: "2026-12-0" + (i + 1),
              planned: 100,
              spent,
              status: spent > 100 ? "behind" : spent === 100 ? "neutral" : "ahead",
            })),
      }}
    />
  );
}
export const Pace = { render: PaceDemo };
export const NoBudget = { render: PaceDemo, args: { empty: true } };
function SpendingDrilldown({ children }) {
  const [selection, set] = useState(null);
  return (
    <>
      <Dialog>
        {children(set)}
        <Content aria-describedby={undefined}>
          <Title>Spending breakdown</Title>
          <SpendingSummaryBreakdown result={spending} />
        </Content>
      </Dialog>
      <SpendingDetail
        data={spending}
        group={selection?.label ? selection : null}
        drillDown={selection?.scope ? selection : null}
        onSelect={set}
        onClose={() => set(null)}
      />
    </>
  );
}
export const Summary = {
  render: () => (
    <SpendingDrilldown>
      {(select) => (
        <SpendingSummary
          result={spending}
          today="2026-03-15"
          days={31}
          averageCents={245}
          largestGroup={groups[1]}
          onSelect={select}
        />
      )}
    </SpendingDrilldown>
  ),
};
export const Trends = {
  render: () => (
    <SpendingDrilldown>
      {(select) => (
        <FinanceSpendingTrends dashboard={spending} comparison={null} onSelect={select} />
      )}
    </SpendingDrilldown>
  ),
};
const movement = {
  key: "rent",
  date: "2026-12-07",
  source: { kind: "obligation", id: "rent" },
  displayName: "Studio rent",
  currency: "USD",
  amountCents: 90000,
  cadence: "monthly",
  occurrence: null,
  recordedAt: null,
};
export const Agenda = {
  render: () => (
    <FinanceCashflowAgenda
      schedule={{ dated: [movement], undated: [] }}
      renderItem={(row) => (
        <CashflowOccurrenceItem key={row.key} row={row} canSchedule={false} canInspect={false} />
      )}
    />
  ),
};
export const Recurring = {
  render: () => <RecurringCostSection obligations={[obligation]} accounts={[account]} />,
};
export const Reimbursement = { render: () => <FinanceReimbursementList /> };
export const Scenario = { render: () => <FinanceScenarioComparison /> };
export const Review = { render: () => <FinanceAgentReviewQueue /> };
export const Activity = {
  render: () => (
    <FinanceActivityEntry
      entry={{
        ...f.activity,
        evidence: { ...f.activity.evidence, nextCursor: null, totalChanges: 1 },
      }}
    />
  ),
};
export const Position = {
  render: () => (
    <FinancePositionMaterial
      wealth
      result={{
        communication: { requiredDisclosures: [] },
        data: {
          cash: 1240,
          investments: 3600,
          debt: 400,
          netWorth: 4440,
          asOf: account.updatedAt,
          ledger: { trustworthy: true },
        },
      }}
    />
  ),
};
function ScopeDemo() {
  const [ids, set] = useState([account.id]);
  return (
    <Reopen label="choose accounts">
      {(close) => (
        <AccountScopeDialog
          disabled={false}
          feedback={null}
          accounts={[account]}
          transactions={[transaction]}
          selectedIds={ids}
          scope="spend"
          onChange={(_, id, v) => set(v ? [id] : [])}
          onReset={() => set([account.id])}
          onOpenChange={(v) => !v && close()}
        />
      )}
    </Reopen>
  );
}
export const Scope = { render: ScopeDemo };
export const Duplicate = {
  render: () => (
    <Reopen label="compare accounts">
      {(close) => (
        <AccountDuplicateDialog
          account={account}
          candidates={[
            { ...account, id: "manual-checking", name: "Manual checking", provider: "manual" },
          ]}
          onClose={close}
        />
      )}
    </Reopen>
  ),
};
export const Basis = {
  render: () => (
    <Reopen label="balance basis">
      {(close) => (
        <BalanceBasisForm
          account={{ ...account, accountRevision: "1" }}
          previousBasis={null}
          transactions={[]}
          coverage={{ complete: true, truncated: false, transactionLimit: 1000 }}
          onClose={close}
          onSaved={close}
        />
      )}
    </Reopen>
  ),
};
export const Buckets = {
  render: () => <FinanceBudgetBucketManager categories={categories} month="2026-12" />,
};
function PaydayDemo() {
  const [stream, set] = useState("job-a");
  return (
    <PaydayView
      view={f.payday}
      incomeStreams={[
        { id: "job-a", displayName: "Main job" },
        { id: "job-b", displayName: "Other job" },
      ]}
      selectedIncomeStreamId={stream}
      onIncomeStreamChange={set}
      onConfirmSchedule={noop}
      onReviewActuals={noop}
      onConfirmBalance={noop}
      onRefresh={noop}
    />
  );
}
export const Payday = { render: PaydayDemo };
export const Match = {
  render: () => (
    <Reopen label="match occurrence">
      {(close) => (
        <OccurrenceMatchDialog
          occurrence={{
            key: "rent/date/0",
            occurrenceId: "rent",
            source: { kind: "obligation", id: "rent" },
            accountId: account.id,
            displayName: "Studio rent",
            localDate: "2026-12-07",
            inCurrentSchedule: true,
            expectedAmountCents: 90000,
            remainingExpectedCents: 90000,
            currencyCode: "USD",
            matchIds: [],
          }}
          candidates={[]}
          matchEvents={[]}
          onClose={close}
          onSaved={close}
        />
      )}
    </Reopen>
  ),
};
function BulkDemo() {
  const selection = useFinanceBulkSelection([transaction]);
  return (
    <>
      <div className="flex items-center gap-2">
        {selection.control(transaction)} Northside Books
      </div>
      <FinanceBulkCategorization selection={selection} categories={categories} />
    </>
  );
}
export const Bulk = { render: BulkDemo };
export const Goals = {
  render: () => (
    <Reopen label="update goal">
      {(close) => (
        <GoalProgressConfirmation goal={goal} todayLocalDate="2026-10-18" onClose={close} />
      )}
    </Reopen>
  ),
};
export const Conversation = {
  render: () => <FinanceConversationThread messages={[f.message]} onRendered={noop} />,
};
export const Automation = {
  render: () => <AutomationVerification scheduleId="weekly-review" disabled={false} />,
};
export const Setup = {
  render: () => (
    <FinancePrerequisiteScreen
      title="Connect an account"
      returnTo="/finances/spending"
      readiness={{
        reason: "Choose an account to include in your spending plan.",
        action: "Account settings",
        href: "/finances/accounts",
      }}
    />
  ),
};
export const Plan = {
  render: () => (
    <Reopen label="edit plan">
      {(close) => (
        <FinancePlanEditor
          plan={null}
          categories={categories}
          accounts={[account]}
          goals={[goal]}
          pending={false}
          onSave={close}
          onClose={close}
        />
      )}
    </Reopen>
  ),
};
export const Rhythm = {
  render: () => (
    <SpendingDrilldown>
      {(select) => <FinanceSpendingRhythm dashboard={spending} onSelect={select} />}
    </SpendingDrilldown>
  ),
};
export const Bubbles = {
  render: () => (
    <SpendingDrilldown>
      {(select) => <SpendingBubbles groups={groups} onSelect={select} />}
    </SpendingDrilldown>
  ),
};
export const Period = { render: () => <FinancePeriodReviewPage id={f.review.id} /> };
export const Category = {
  render: () => (
    <Reopen label="add category">{(close) => <FinanceCategoryDialog onClose={close} />}</Reopen>
  ),
};
export const Connect = { render: () => <PlaidConnectButton onConnected={async () => {}} /> };
function NavigationDemo() {
  const loc = useLocation();
  return (
    <FinanceSidebarNavigation
      section={financeSectionFromPath(loc.pathname)}
      ownerId="preview-owner"
      sessionKey="preview"
      onNavigate={noop}
      reviewCount={2}
    />
  );
}
export const Navigation = { render: NavigationDemo };
