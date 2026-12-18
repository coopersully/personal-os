import {
  type Database,
  financeAccounts,
  financeProviderItems,
  financeTransactions,
} from "@personal-os/database";
import {
  addLocalDays,
  type FinancePayrollTransition,
  localDateAt,
  localDateToIso,
} from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { loadFinanceAuthorization } from "./finance/context.js";
import { providerHistoryGaps, rememberGaps } from "./finance/provider-history-gaps.js";
import { createFinanceSetupDraftService } from "./finance/setup-draft-service.js";
import type { QaFixtureAccount } from "./qa-fixtures.js";

const payroll = new Map<string, FinancePayrollTransition["kind"] | "preview">([
  ["qa-finance-preview", "preview"],
  ["qa-finance-switch", "payroll_switch"],
  ["qa-finance-job", "job_change"],
  ["qa-finance-concurrent", "concurrent"],
  ["qa-finance-split", "split_deposit"],
]);

export function financeQaAccounts(password: string): QaFixtureAccount[] {
  const cases = [
    ["00", "preview", "Alex Baker", "Two payroll descriptions awaiting a decision, plus a refund."],
    [
      "01",
      "switch",
      "Jules Park",
      "Same job after a payroll processor change, with one final payment from the old service.",
    ],
    [
      "02",
      "job",
      "Riley Hughes",
      "A new employer, with exactly the same deposits as the processor switch.",
    ],
    ["03", "concurrent", "Kai Novak", "Two ongoing jobs with independent pay schedules."],
    ["04", "split", "Taylor Wells", "One paycheck split between spending and savings."],
    [
      "05",
      "ledger",
      "River Cruz",
      "A paid bill, the next unpaid bill, a split purchase, partial reimbursement and period review.",
    ],
    [
      "06",
      "currency",
      "Ari Ellis",
      "Manual USD and EUR accounts with a purchase in each currency.",
    ],
    [
      "07",
      "gap",
      "Robin Hale",
      "An otherwise current connection missing part of its transaction history.",
    ],
    ["08", "reconnect", "Finley Grant", "A single bank connection requiring reauthorization."],
    [
      "09",
      "import",
      "Drew Diaz",
      "Edited Venmo notes, opposite transfers, a confirmed duplicate and three distinct review cases.",
    ],
  ] as const;
  return cases.map(([suffix, name, displayName, description]) => ({
    description,
    displayName,
    password,
    email: `qa+finance-${name}@nohmi.test`,
    id: `fb0000${suffix}-0000-4000-8000-000000000001`,
    key: `qa-finance-${name}`,
    scenario: "finance",
  }));
}

export function payrollScenario(account: QaFixtureAccount) {
  return payroll.get(account.key);
}

export async function reviewQaPayroll(
  db: Database,
  account: QaFixtureAccount,
  now: Date,
  id: (n: number) => string,
) {
  const kind = payrollScenario(account);
  if (!kind || kind === "preview") return;
  const userId = account.id;
  const context = await loadFinanceAuthorization({
    db,
    principal: { userId, actorId: userId, actorType: "user", scopes: new Set(["finances:write"]) },
    requestId: account.key,
  });
  const service = createFinanceSetupDraftService({ db, now: () => now });
  const draft = await service.getFinanceSetupDraft(userId);
  const previousId = id(470);
  const currentId = id(9310);
  const { draft: afterPay } = await service.confirmFinanceSetupDraft(
    {
      reviewRevision: draft.reviewRevision,
      idempotencyKey: "qa-pay-review",
      pay: draft.pay.map(({ id, revision }) => ({
        id,
        revision,
        keep: id === currentId || kind === "concurrent" || kind === "split_deposit",
      })),
      payReview: { transition: { previousId, currentId, kind } },
      bills: [],
    },
    context,
  );
  await service.confirmFinanceSetupDraft(
    {
      reviewRevision: afterPay.reviewRevision,
      idempotencyKey: "qa-bill-review",
      pay: [],
      bills: afterPay.bills.map(({ id, revision }) => ({ id, revision, keep: true })),
    },
    context,
  );
}

export async function addFinanceRecoveryScenario(
  db: Database,
  account: QaFixtureAccount,
  now: Date,
  id: (n: number) => string,
) {
  const userId = account.id;
  const local = localDateAt(now, "America/New_York");
  const cash = {
    userId,
    name: "Everyday checking",
    institution: "River Bank",
    kind: "cash" as const,
    ownershipType: "individual" as const,
    ownershipShareBps: 10000,
    currencyCode: "USD",
    balance: 200_000,
    createdAt: new Date(now.getTime() - 30 * 86400000),
    updatedAt: now,
    lastSyncedAt: now,
    syncState: "current" as const,
  };
  if (account.key === "qa-finance-currency") {
    for (const [index, currencyCode] of ["EUR", "USD"].entries()) {
      const accountId = id(400 + index);
      await db.insert(financeAccounts).values({
        ...cash,
        id: accountId,
        name: `${currencyCode} wallet`,
        currencyCode,
        provider: "manual",
        status: "manual",
      });
      await db.insert(financeTransactions).values({
        id: id(440 + index),
        userId,
        accountId,
        currencyCode,
        merchant: "Bookshop",
        amount: 5000,
        direction: "expense",
        transactionDate: localDateToIso(addLocalDays(local, -1)),
        createdAt: now,
        updatedAt: now,
      });
    }
    return;
  }
  const reconnect = account.key === "qa-finance-reconnect";
  const itemId = id(400);
  const providerItemId = `fixture-${itemId}`;
  const lastSyncedAt = new Date(now.getTime() - 5 * 86400000);
  const error = reconnect
    ? {
        syncState: "blocked" as const,
        syncErrorCategory: "authorization" as const,
        syncErrorCode: "ITEM_LOGIN_REQUIRED",
        syncError: "Reconnect River Bank.",
        syncRecovery: "reconnect" as const,
        syncFailureCount: 1,
      }
    : {};
  await db.insert(financeProviderItems).values({
    userId,
    id: itemId,
    provider: "plaid",
    providerItemId,
    encryptedCredentials: {
      version: 1,
      ciphertext: "fixture-not-a-credential",
      iv: "fixture",
      tag: "fixture",
    },
    syncState: "current",
    lastSyncedAt: reconnect ? lastSyncedAt : now,
    createdAt: cash.createdAt,
    updatedAt: now,
    ...error,
  });
  const [row] = await db
    .insert(financeAccounts)
    .values({
      ...cash,
      id: itemId,
      provider: "plaid",
      providerItemRecordId: itemId,
      providerItemId,
      providerAccountId: `fixture-account-${itemId}`,
      providerType: "depository",
      providerSubtype: "checking",
      status: reconnect ? "needs_reauth" : "connected",
      lastSyncedAt,
      ...error,
    })
    .returning();
  if (!row) throw new Error("Missing recovery account");
  if (!reconnect) {
    await rememberGaps(db, itemId, [row], null, new Date(now.getTime() - 86400000));
    const gap = (await providerHistoryGaps(db, [itemId], now)).get(itemId);
    if (!gap) throw new Error("Missing QA provider history gap");
    await db
      .update(financeAccounts)
      .set({ ...gap, lastSyncedAt: now })
      .where(eq(financeAccounts.id, itemId));
  }
}
