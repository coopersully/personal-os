import assert from "node:assert/strict";
import {
  type Database,
  financeActiveTransactionCoverage,
  financeActiveTransactions,
} from "@personal-os/database";
import { addLocalDays, localDateAt, localDateToIso, setupPaySources } from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { createFinanceGlanceService } from "../finance/glance-service.js";
import { createFinanceService } from "../finance/service.js";
import { createFinanceSetupDraftService } from "../finance/setup-draft-service.js";
import { verifyPassword } from "../security.js";
import { qaFixtureAccounts } from "./fixtures.js";

const clean = new Map([
  ["qa-empty", "ready"],
  ["qa-onboarding-new", "welcome"],
  ["qa-onboarding-google", "google"],
  ["qa-onboarding-apple", "icloud"],
  ["qa-onboarding-finances", "finances"],
  ["qa-onboarding-ready", "ready"],
]);

const transitions = new Map([
  ["qa-finance-switch", "payroll_switch"],
  ["qa-finance-job", "job_change"],
  ["qa-finance-concurrent", "concurrent"],
  ["qa-finance-split", "split_deposit"],
]);
const roles = [
  ...clean.keys(),
  ...transitions.keys(),
  "demo-full",
  "qa-loaded",
  "qa-recovery",
  "qa-finance-setup",
  "qa-finance-preview",
  "qa-finance-ledger",
  "qa-finance-gap",
  "qa-finance-reconnect",
  "qa-finance-currency",
  "qa-finance-import",
];

/** Check only disposable, freshly loaded QA users. Strict mode also exercises startup repair
 * and repeated maintenance, both of which intentionally write to the isolated test database. */
export async function checkFinanceFixtures(db: Database, at: Date, strict: boolean) {
  const now = () => at;
  const local = localDateAt(at, "America/New_York");
  const day = (offset: number) => localDateToIso(addLocalDays(local, offset));
  const finance = createFinanceService({ db, now });
  const glance = createFinanceGlanceService({ db, now, budgets: finance });
  const setup = createFinanceSetupDraftService({ db, now });
  const catalog = new Set(qaFixtureAccounts.map((row) => row.key));
  assert.equal(catalog.size, qaFixtureAccounts.length, "Duplicate QA persona");
  const missing = roles.filter((key) => !catalog.has(key));
  if (strict) {
    assert.deepEqual(missing, [], "Missing Finance QA users");
    await finance.backfillLearning();
    await finance.backfillSetupIntegrity();
    await finance.backfillLedgerIntegrity();
    // Discovery also runs after startup. A second pass must preserve the reviewed stream IDs.
    for (let pass = 0; pass < 2; pass++) await finance.backfillCashflowInsights();
  }
  const rows = [];
  let payrollEvidence: string[] | undefined;
  for (const { key, id, email, password } of qaFixtureAccounts) {
    const user = await db.query.users.findFirst({ where: (row, { eq }) => eq(row.id, id) });
    assert(
      user && user.email === email && (await verifyPassword(password, user.passwordHash)),
      `${key} credentials`,
    );
    const accounts = await db.query.financeAccounts.findMany({
      where: (row, { eq }) => eq(row.userId, id),
    });
    const postings = await db
      .select()
      .from(financeActiveTransactions)
      .where(eq(financeActiveTransactions.userId, id));
    const coverage = await db
      .select()
      .from(financeActiveTransactionCoverage)
      .where(eq(financeActiveTransactionCoverage.userId, id));
    if (["qa-finance-switch", "qa-finance-job", "qa-finance-preview"].includes(key)) {
      const evidence = postings
        .filter((row) => row.direction === "income")
        .map((row) => [row.transactionDate, row.merchant, row.amount].join("|"))
        .sort();
      assert(
        evidence.some((row) => row.includes("FINAL PAYMENT")),
        key,
      );
      assert(
        evidence.some((row) => row.includes("refund")),
        key,
      );
      payrollEvidence ??= evidence;
      assert.deepEqual(
        evidence,
        payrollEvidence,
        "Switch and job change must use the same deposits",
      );
    }
    const onboarding = await db.query.financeOnboardingStates.findFirst({
      where: (row, { eq }) => eq(row.userId, id),
    });
    const complete = Boolean(onboarding?.completedAt);
    const draft = await setup.getFinanceSetupDraft(id);
    const forecast = await finance.getForecast(id);
    const card = await glance.getFinanceGlance(id);
    const verdict = draft.verdict;
    const transition = transitions.get(key);
    const streams = await db.query.financeIncomeStreams.findMany({
      where: (row, { eq }) => eq(row.userId, id),
    });
    const expectedStreams =
      transition || key === "qa-finance-preview"
        ? 2
        : [
              "demo-full",
              "qa-loaded",
              "qa-finance-setup",
              "qa-recovery",
              "qa-finance-ledger",
            ].includes(key)
          ? 1
          : 0;
    assert.equal(streams.length, expectedStreams, `${key} stream count after discovery`);
    const reviewed = draft.pay.filter((row) => row.reviewed);
    const checkAmount = (amountCents: number, untilDate: string) => {
      assert(verdict.state === "estimate", `${key} should have an estimate`);
      assert.equal(verdict.amountCents, amountCents, `${key} setup`);
      assert.equal(verdict.untilDate, untilDate, `${key} setup horizon`);
      assert.equal(forecast.safeToSpend, amountCents / 100, `${key} Forecast`);
      assert.equal(forecast.untilDate, untilDate, `${key} Forecast horizon`);
      assert.deepEqual(card.leftToSpend, { amountCents, untilDate }, `${key} Glance`);
    };
    if (clean.has(key)) {
      assert.equal(user.setupCurrentStep, clean.get(key), key);
      assert.equal(
        accounts.length + postings.length + draft.pay.length + draft.bills.length,
        0,
        key,
      );
      assert(!complete, key);
    } else if (key === "demo-full") {
      assert(complete && accounts.length === 4 && postings.length > 100, key);
      assert.equal(coverage.length, 4, key);
      assert(
        coverage.every((row) => row.throughDate === day(-1)),
        key,
      );
      assert(
        postings.every((row) => row.currencyCode === "USD"),
        "Missing demo currency",
      );
      assert.equal(draft.plan.incomeMonthlyCents, 825000, key);
      const untilDate =
        local.day < 15
          ? day(15 - local.day)
          : new Date(Date.UTC(local.year, local.month, 1)).toISOString().slice(0, 10);
      const bills = [
        [3, 280000],
        [10, 12500],
        [14, 7500],
      ] as const;
      const remaining = bills.reduce(
        (balance, [offset, cost]) => balance - (day(offset) <= untilDate ? cost : 0),
        842534,
      );
      // Left to spend stays above the checking balance basis's $500 protected minimum.
      checkAmount(remaining - 50_000, untilDate);
      const profile = await db.query.financeProfiles.findFirst({
        where: (row, { eq }) => eq(row.userId, id),
      });
      assert.equal(profile?.grossAnnualIncome, 14500000, key);
      assert.equal(profile.nextPayday, untilDate, key);
      assert.equal(profile.payFrequency, "semimonthly", key);
      assert.equal(
        postings.filter((row) => row.merchant === "HARBOR ARTS PAYROLL").length,
        local.day < 15 ? 9 : 10,
        key,
      );
    } else if (key === "qa-loaded") {
      assert(complete && postings.length > 0 && !reviewed.length, key);
    } else if (key === "qa-recovery") {
      assert(
        accounts.some((row) => row.status === "needs_reauth") &&
          accounts.some((row) => row.currencyCode === null),
        key,
      );
    } else if (key === "qa-finance-setup" || key === "qa-finance-preview") {
      assert(
        !complete && accounts.length === 6 && draft.bills.length === 4 && reviewed.length === 0,
        key,
      );
      assert.equal(draft.pay.length, key === "qa-finance-preview" ? 2 : 1, key);
    } else if (transition) {
      const current = reviewed.find((row) => row.transition?.kind === transition);
      const previous = [...draft.pay, ...(draft.pastPay ?? [])].find(
        (row) => row.id === current?.transition?.previousId,
      );
      assert(
        complete && previous && current && draft.bills.every((row) => row.status === "active"),
        key,
      );
      assert.equal(
        previous.status,
        ["concurrent", "split_deposit"].includes(transition) ? "active" : "paused",
        key,
      );
      assert.equal(
        current.jobId,
        ["payroll_switch", "split_deposit"].includes(transition) ? previous.id : current.id,
        key,
      );
      assert.equal(setupPaySources(draft).length, transition === "concurrent" ? 2 : 1, key);
      if (transition === "split_deposit") {
        assert.notEqual(current.accountId, previous.accountId, key);
        assert.equal(setupPaySources(draft)[0]?.id, previous.id, key);
        assert.equal(current.amountCents + previous.amountCents, 412500, key);
      }
      checkAmount(677534, day(7));
    } else if (key === "qa-finance-gap") {
      assert.equal(accounts[0]?.syncErrorCode, "plaid_account_history_gap", key);
      assert(
        await db.query.financeAccountGaps.findFirst({ where: (row, { eq }) => eq(row.userId, id) }),
        key,
      );
    } else if (key === "qa-finance-reconnect") {
      assert.equal(accounts[0]?.currencyCode, "USD", key);
      assert.equal(card.reasonCode, "reconnect_needed", key);
    } else if (key === "qa-finance-currency") {
      assert.deepEqual(postings.map((row) => row.currencyCode).sort(), ["EUR", "USD"], key);
      assert.equal(forecast.unavailableReason, "mixed_currency", key);
    } else if (key === "qa-finance-ledger") {
      checkAmount(391500, day(7));
      const account = accounts[0];
      const pay = reviewed[0];
      assert(account && pay, key);
      const cashflow = await finance.getFinanceCashflowProjection(id, {
        from: day(-1),
        to: day(7),
        accountIds: [account.id],
        selectedIncomeStreamId: pay.id,
      });
      assert.equal(cashflow.projection.status, "estimated", key);
      assert.equal(cashflow.projection.endingBalanceMinorUnits, 651500, key);
      const paid = cashflow.schedule.occurrences.find((row) => row.localDate === day(-1));
      assert(paid?.matchState === "matched" && paid.matchedAmountCents === 8500, key);
      const claim = await db.query.financeReimbursements.findFirst({
        where: (row, { eq }) => eq(row.userId, id),
      });
      assert(claim?.expectedAmount === 6000 && claim.receivedAmount === 2500, key);
      const active = await db.query.financeTransactionAllocations.findMany({
        where: (row, { eq, and }) => and(eq(row.userId, id), eq(row.state, "active")),
      });
      const receipt = active.find((row) => row.id === claim.allocationId);
      assert(
        receipt && active.filter((row) => row.transactionId === receipt.transactionId).length === 2,
        key,
      );
      const review = await db.query.financePeriodReviews.findFirst({
        where: (row, { eq }) => eq(row.userId, id),
      });
      assert(review && review.periodEnd === day(-1), key);
      assert.deepEqual(
        review.report.spending,
        { gross: 210.6, personal: 185.6, savings: -185.6, budgetVariance: null },
        key,
      );
    } else if (key === "qa-finance-import") {
      const wallet = accounts.find((row) => row.provider === "venmo");
      assert(wallet && postings.some((row) => row.notes === "Work lunch"), key);
      const preview = (...lines: string[]) =>
        finance.previewCsv(id, {
          accountId: wallet.id,
          provider: "venmo",
          csv: [
            "Date,Type,Amount (total),Name,Note,ID",
            ...lines.map((line) => `${day(-1)},${line}`),
          ].join("\n"),
        });
      const lunch = await preview("Payment,-20,Shop,Lunch,stable-id");
      assert(lunch.importable === 0 && lunch.ambiguous === 1, key);
      const transfers = await preview(
        "Standard Transfer,20,Bank,,",
        "Standard Transfer,-20,Bank,,",
      );
      assert(
        transfers.duplicates === 2 && transfers.importable === 0 && transfers.ambiguous === 0,
        key,
      );
      if (strict)
        for (let i = 0; i < 2; i++)
          await finance.refreshMaintenanceQuestionsForUser(id, { type: "all_outstanding" });
      const reviews = await db.query.financeReviewCases.findMany({
        where: (row, { eq }) => eq(row.userId, id),
      });
      for (const reason of ["amount_changed", "refund_or_reversal", "possible_reimbursement"]) {
        assert(
          reviews.some((row) => row.status === "open" && row.reason === reason),
          `${key} ${reason}`,
        );
      }
      assert.equal((await finance.getLedgerHealth(id)).possibleDuplicates, 0, key);
    }
    if (!reviewed.length) {
      assert.equal(card.leftToSpend, null, `${key} Glance exposed unconfirmed pay`);
      assert.equal(forecast.safeToSpend, null, `${key} Forecast exposed unconfirmed pay`);
      assert.equal(verdict.state, "unknown", `${key} setup exposed unconfirmed pay`);
    }
    rows.push({
      key,
      accounts: accounts.length,
      postings: postings.length,
      coverage: coverage.length,
      complete,
      reviewed: reviewed.length,
      bills: draft.bills.length,
      forecast: forecast.unavailableReason ?? forecast.safeToSpend,
      glance: card.reasonCode ?? card.state,
    });
  }
  return { rows, missing };
}
