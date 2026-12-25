import {
  addLocalDays,
  type FinanceSetupDraft,
  financeAccountListSchema,
  financeGlanceResponseSchema,
  financeOnboardingSnapshotSchema,
  financeReviewCaseSchema,
  financeSetupDraftResponseSchema,
  localDateToIso,
  parseLocalDate,
  setupPaySources,
} from "@personal-os/domain";
import { expect, type Page, test } from "@playwright/test";
import { type QaFixtureAccount, qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { webUrl } from "./renderer.js";

// A newly registered persona must get its own expectation. Never silently skip an account
// or infer a transition from the same deposit history that the product is evaluating.
const onboarding = new Map([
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
const unfinished = new Map([
  ["qa-empty", "missing"],
  ["qa-recovery", "ownership_required"],
  ["qa-finance-setup", "usable"],
  ["qa-finance-preview", "usable"],
]);
const connectionProblems = new Map([
  ["qa-recovery", /^Travel card American Express .*Reconnect this account/],
  ["qa-finance-gap", /^Everyday checking River Bank .*service issue is preventing updates/],
  ["qa-finance-reconnect", /^Everyday checking River Bank .*Reconnect this account/],
]);
const overview = new Map([
  ["demo-full", "$23,625.34"],
  ["qa-loaded", "$23,625.34"],
  ["qa-finance-ledger", "$4,000.00"],
  ["qa-finance-currency", "—"],
  ["qa-finance-gap", "—"],
  ["qa-finance-reconnect", "—"],
  ["qa-finance-import", "—"],
]);

test.beforeAll(() => {
  expect(qaFixtureAccounts.map((row) => row.key).sort()).toEqual(
    [...onboarding.keys(), ...transitions.keys(), ...unfinished.keys(), ...overview.keys()].sort(),
  );
});

// This context shares the browser's cookies. No service credentials, storage state injection,
// stubs or seeded session tokens. A redirected API request is not an authenticated result.
async function read(page: Page, path: string) {
  // Metro can reset an idle socket. Retry only a dropped GET, never an HTTP failure.
  const response = await page.request.get(path, { maxRedirects: 0, maxRetries: 2 });
  expect(response.status(), path).toBe(200);
  return response.json();
}

async function signIn(page: Page, account: QaFixtureAccount) {
  await page.goto("/login", { waitUntil: "domcontentloaded", timeout: 90_000 });
  // A cold Metro cache compiles the initial bundle on the first browser visit.
  await expect(page.getByLabel("Email")).toBeVisible({ timeout: 120_000 });
  expect(new URL(page.url()).origin).toBe(webUrl);
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const step = onboarding.get(account.key);
  await expect(page).toHaveURL(webUrl + (step ? "/setup" : "/today"));
  const { user } = await read(page, "/v1/me");
  expect(user).toMatchObject({
    id: account.id,
    email: account.email,
    setup: { currentStep: step ?? "ready" },
  });
  if (step) {
    await expect(page.locator(`h1[data-setup-step="${step}"]`)).toBeVisible();
  } else {
    await page.goto("/finances", { waitUntil: "domcontentloaded" });
  }
}

function checkTransition(draft: FinanceSetupDraft, kind: string) {
  const current = draft.pay.find((row) => row.name === "Harbor Arts payroll");
  const previous = [...draft.pay, ...(draft.pastPay ?? [])].find(
    (row) => row.name === "Northstar Payroll",
  );
  if (!current || !previous) throw new Error("Missing one of the two payroll records");
  const split = kind === "split_deposit";
  const concurrent = kind === "concurrent";
  expect(current.id).not.toBe(previous.id);
  expect(current).toMatchObject({
    reviewed: true,
    status: "active",
    amountCents: split ? 50000 : concurrent ? 75000 : 412500,
    jobId: split || kind === "payroll_switch" ? previous.id : current.id,
    transition: { kind, currentId: current.id, previousId: previous.id },
  });
  expect(previous).toMatchObject({
    status: split || concurrent ? "active" : "paused",
    amountCents: split ? 362500 : 412500,
  });
  if (split) expect(current.accountId).not.toBe(previous.accountId);
  const sources = setupPaySources(draft).map(({ id }) => id);
  expect(sources.sort()).toEqual(
    concurrent ? [current.id, previous.id].sort() : [split ? previous.id : current.id],
  );
}

// The demo is paid on the 1st/15th. Use the fixture's local day and include only
// those of its three bills due by that payday, then keep the checking basis's
// $500 protected minimum aside.
function demoPayday(draft: FinanceSetupDraft) {
  const local = parseLocalDate(draft.asOf);
  const untilDate =
    local.day < 15
      ? localDateToIso(addLocalDays(local, 15 - local.day))
      : new Date(Date.UTC(local.year, local.month, 1)).toISOString().slice(0, 10);
  let amountCents = 842534 - 50_000;
  for (const [offset, cost] of [
    [3, 280000],
    [10, 12500],
    [14, 7500],
  ] as const) {
    if (localDateToIso(addLocalDays(local, offset)) <= untilDate) amountCents -= cost;
  }
  return { amountCents, untilDate };
}

async function checkLedger(page: Page) {
  const { reimbursements } = await read(page, "/v1/finances/reimbursements");
  expect(reimbursements.reimbursements).toMatchObject([
    { expectedAmount: 60, receivedAmount: 25, status: "partially_received" },
  ]);
  await page.goto("/finances/transactions", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Neighborhood Market", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/125\.60/).first()).toBeVisible();
}

async function checkReviews(page: Page) {
  const { reviews } = await read(page, "/v1/finances/review");
  // Background learning also queues uncategorized merchants and normalizes their casing.
  // Keep the three independent reviews regardless of when that pass runs.
  const independent = financeReviewCaseSchema
    .array()
    .parse(reviews)
    .filter((row) => row.reason !== "unknown_merchant")
    .map(({ reason, status, transaction }) => [reason, status, transaction.merchant.toLowerCase()]);
  expect(independent.sort()).toEqual([
    ["amount_changed", "open", "grocery delivery"],
    ["possible_reimbursement", "open", "rail ticket"],
    ["refund_or_reversal", "open", "bookshop"],
  ]);
  const { health } = await read(page, "/v1/finances/health");
  expect(health.possibleDuplicates).toBe(0);
  await page.goto("/finances/transactions", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/^Grocery delivery$/i).first()).toBeVisible();
}

for (const account of qaFixtureAccounts) {
  const { key } = account;
  test(`${key} signs in and sees its own Finance state`, async ({ page }) => {
    await signIn(page, account);
    const [setup, source, card, projection, balances] = await Promise.all(
      ["setup/draft", "onboarding", "glance", "forecast", "accounts"].map((path) =>
        read(page, `/v1/finances/${path}`),
      ),
    );
    const { draft } = financeSetupDraftResponseSchema.parse(setup);
    const { glance } = financeGlanceResponseSchema.parse(card);
    const { accounts } = financeAccountListSchema.parse(balances);
    const snapshot = financeOnboardingSnapshotSchema.parse(source);
    const problem = connectionProblems.get(key);
    if (problem) {
      const reminder = page.getByRole("dialog", { name: "Check your connections" });
      await expect(reminder.getByRole("link", { name: problem })).toBeVisible();
      await reminder.getByRole("button", { name: "Snooze for 15 minutes" }).click();
      await expect(reminder).toBeHidden();
    }
    const transition = transitions.get(key);
    const ledger = key === "qa-finance-ledger";
    if (transition || ledger || key === "demo-full") {
      if (transition) checkTransition(draft, transition);
      if (key === "demo-full") {
        expect(draft.plan.incomeMonthlyCents).toBe(825000);
        const { profile } = await read(page, "/v1/finances/profile");
        expect(profile).toMatchObject({ grossAnnualIncome: 145000, payFrequency: "semimonthly" });
      }
      const expected =
        key === "demo-full"
          ? demoPayday(draft)
          : {
              amountCents: ledger ? 391500 : 677534,
              untilDate: localDateToIso(addLocalDays(parseLocalDate(draft.asOf), 7)),
            };
      expect(draft.verdict).toMatchObject({ state: "estimate", ...expected });
      expect(glance.leftToSpend).toEqual(expected);
      expect(projection.forecast).toMatchObject({
        safeToSpend: expected.amountCents / 100,
        untilDate: expected.untilDate,
      });
    } else {
      expect(draft.pay.filter((p) => p.reviewed)).toHaveLength(0);
      expect(draft.verdict.state).toBe("unknown");
      expect(glance.leftToSpend).toBeNull();
      expect(projection.forecast.safeToSpend).toBeNull();
    }

    if (onboarding.has(key) || key === "qa-empty") {
      expect(accounts).toHaveLength(0);
      expect(draft.pay).toHaveLength(0);
      expect(draft.bills).toHaveLength(0);
      expect(snapshot.completedAt).toBeNull();
      expect(snapshot.source.state).toBe("missing");
      if (onboarding.has(key)) return;
    }
    const pending = unfinished.get(key);
    if (pending) {
      expect(snapshot.completedAt).toBeNull();
      expect(snapshot.source.state).toBe(pending);
      if (pending === "usable") {
        expect(draft.pay).toHaveLength(key === "qa-finance-preview" ? 2 : 1);
        expect(draft.pay.every((row) => !row.transition && row.status === "needs_review")).toBe(
          true,
        );
        expect(draft.bills).toHaveLength(4);
      }
      await expect(page).toHaveURL(/\/finances\/setup(?:\?|$)/);
      const setupReview = page.getByRole("region", { name: "Setup review" });
      await expect(setupReview.getByText(snapshot.source.summary, { exact: true })).toBeVisible();
      return;
    }

    expect(snapshot.completedAt).not.toBeNull();
    const content = page.locator(".expo-workspace-content");
    const cash = transition ? "$30,875.34" : overview.get(key);
    await expect(content.getByRole("button", { name: `Cash, ${cash}`, exact: true })).toBeVisible();
    if (key === "qa-finance-reconnect") expect(glance.reasonCode).toBe("reconnect_needed");
    if (key === "qa-finance-gap")
      expect(projection.forecast.unavailableReason).toBe("stale_source");
    if (key === "qa-finance-currency") {
      expect(accounts.map((a) => a.currencyCode).sort()).toEqual(["EUR", "USD"]);
      expect(glance.reasonCode).toBe("mixed_currency");
    }
    if (ledger) await checkLedger(page);
    if (key === "qa-finance-import") await checkReviews(page);
  });
}
