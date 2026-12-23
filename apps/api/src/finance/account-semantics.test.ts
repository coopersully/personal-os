import { type FinanceAccount, financeAccountBalances } from "@personal-os/domain";
import {
  accountMatchesQuery,
  financeAccountKindFromProviderType,
  summarizeFinanceAccounts,
} from "./account-semantics.js";

const now = "2026-08-27T12:00:00.000Z";

function account(overrides: Partial<FinanceAccount> = {}): FinanceAccount {
  return {
    balance: 100,
    createdAt: now,
    currencyCode: "USD",
    id: crypto.randomUUID(),
    includeInPlanning: true,
    institution: "Example Bank",
    kind: "cash",
    kindSource: "user",
    lastSyncedAt: null,
    name: "Checking",
    ownershipShare: 1,
    ownershipType: "individual",
    provider: "manual",
    providerSubtype: null,
    providerType: null,
    status: "manual",
    synchronization: {
      failureCode: null,
      failureCount: 0,
      lastAttemptAt: null,
      lastSuccessAt: null,
      message: null,
      nextRetryAt: null,
      recovery: null,
      state: "current",
    },
    updatedAt: now,
    ...overrides,
  };
}

describe("Finance account planning semantics", () => {
  it.each(["stale", "retrying", "blocked"] as const)(
    "qualifies totals for a %s source while preserving useful account balances",
    (state) => {
      const healthy = account({ name: "Healthy", balance: 250 });
      const failed = account({ name: "Failed", balance: 100 });
      failed.synchronization.state = state;
      expect(summarizeFinanceAccounts([healthy, failed])).toMatchObject({
        accountSemantics: { trustworthy: false },
        totals: { cash: null, netWorth: null },
      });
      failed.includeInPlanning = false;
      expect(summarizeFinanceAccounts([healthy, failed])).toMatchObject({
        accountSemantics: { trustworthy: true },
        totals: { cash: 250 },
      });
    },
  );

  it("does not verify a missing balance as zero", () => {
    expect(summarizeFinanceAccounts([account({ balance: null })])).toMatchObject({
      accountSemantics: { trustworthy: false },
    });
  });

  it("does not verify empty coverage or a connected source without a successful sync", () => {
    expect(summarizeFinanceAccounts([]).accountSemantics.trustworthy).toBe(false);
    expect(
      summarizeFinanceAccounts([account({ includeInPlanning: false })]).accountSemantics
        .trustworthy,
    ).toBe(false);
    expect(
      summarizeFinanceAccounts([account({ provider: "plaid", status: "connected" })])
        .accountSemantics.trustworthy,
    ).toBe(false);
  });

  it("keeps duplicate warnings but stops qualifying totals once the duplicate is excluded", () => {
    const included = account();
    const excluded = account({ includeInPlanning: false });
    expect(summarizeFinanceAccounts([included, excluded])).toMatchObject({
      accountSemantics: {
        trustworthy: true,
        possibleDuplicateGroups: [{ accountIds: [included.id, excluded.id].sort() }],
      },
      totals: { cash: 100 },
    });
  });

  it.each([
    ["depository", "cash"],
    ["investment", "investment"],
    ["brokerage", "investment"],
    ["credit", "debt"],
    ["loan", "debt"],
    ["other", "other"],
    [undefined, "cash"],
  ] as const)("maps provider type %s to %s", (providerType, kind) => {
    expect(financeAccountKindFromProviderType(providerType)).toBe(kind);
  });

  it("discloses normalized duplicates and unresolved ownership without inventing a balance", () => {
    const first = account({
      balance: null,
      institution: "Example-Bank",
      ownershipShare: null,
      ownershipType: "unknown",
    });
    const duplicate = account({
      id: crypto.randomUUID(),
      institution: "example bank",
      name: "CHECKING",
    });

    expect(summarizeFinanceAccounts([first, duplicate])).toEqual({
      accountSemantics: {
        excludedAccountIds: [],
        possibleDuplicateGroups: [{ accountIds: [first.id, duplicate.id].sort() }],
        trustworthy: false,
        unresolvedOwnershipAccountIds: [first.id],
      },
      totals: { cash: null, debt: 0, investments: 0, netWorth: null, otherAssets: 0 },
    });
  });

  it("applies every discovery filter independently", () => {
    const investment = account({ kind: "investment", name: "Roth IRA", status: "connected" });
    expect(accountMatchesQuery(investment, { includeExcluded: true })).toBe(true);
    expect(accountMatchesQuery(investment, { includeExcluded: true, kind: "cash" })).toBe(false);
    expect(accountMatchesQuery(investment, { includeExcluded: true, status: "manual" })).toBe(
      false,
    );
    expect(accountMatchesQuery(investment, { includeExcluded: true, query: "roth" })).toBe(true);
    expect(accountMatchesQuery(investment, { includeExcluded: true, query: "checking" })).toBe(
      false,
    );
  });
});

describe("independent balance positions", () => {
  const summary = (accounts: FinanceAccount[]) =>
    financeAccountBalances(accounts, summarizeFinanceAccounts(accounts).accountSemantics);
  const synced = (overrides: Partial<FinanceAccount>) =>
    account({
      provider: "plaid",
      providerType: "depository",
      providerConnectionId: "item-sofi",
      status: "connected",
      kindSource: "provider",
      synchronization: {
        failureCode: null,
        failureCount: 0,
        lastAttemptAt: now,
        lastSuccessAt: now,
        message: null,
        nextRetryAt: null,
        recovery: null,
        state: "current",
      },
      ...overrides,
    });
  it("honors confirmed roles and an excluded checking sibling even in filtered balances", () => {
    const reserves = synced({
      name: "Reserve",
      providerSubtype: "checking",
      confirmedRole: "savings",
    });
    const spending = synced({
      name: "Spending",
      providerSubtype: "savings",
      confirmedRole: "checking",
      balance: 50,
    });
    const vault = synced({ name: "Vault", providerSubtype: "cash management" });
    expect(summary([reserves, spending, vault]).spendingCash.amount).toBe(50);
    const siblings = [vault, { ...spending, includeInPlanning: false }];
    expect(
      financeAccountBalances([vault], summarizeFinanceAccounts([vault]).accountSemantics, siblings)
        .reserveCash.amount,
    ).toBe(100);
  });
  it("preserves a card credit, negative investments and an overdraft to the cent", () => {
    const accounts = [
      account({ balance: -10 }),
      account({ name: "Card", kind: "debt", balance: -100.01, ownershipShare: 0.5 }),
      account({ name: "Investment", kind: "investment", balance: -5 }),
    ];
    expect(summarizeFinanceAccounts(accounts).totals).toMatchObject({
      cash: -10,
      debt: -50.01,
      investments: -5,
      netWorth: 35.01,
    });
    expect(summary(accounts).netWorth.amount).toBe(35.01);
  });
  it("totals the readable accounts and names the ones it leaves out", () => {
    const closing = account({ name: "Closing", kind: "investment", balance: null });
    const accounts = [
      account({ balance: 900 }),
      account({ name: "Card", kind: "debt", balance: 100 }),
      account({ name: "Brokerage", kind: "investment", balance: 250.5 }),
      closing,
    ];
    const result = summary(accounts);
    // `amount` still refuses to pass an incomplete total off as net worth.
    expect(result.netWorth).toMatchObject({
      amount: null,
      partial: { amount: 1_050.5, missingAccountIds: [closing.id] },
    });
    expect(result.investments.partial?.amount).toBe(250.5);
    expect(result.cash).toEqual({ amount: 900, currency: "USD", issues: [] });
    expect(summary([closing]).netWorth.partial).toBeUndefined();
    expect(summary([...accounts, account({ currencyCode: "EUR" })]).netWorth.partial).toBe(
      undefined,
    );
  });
  it("keeps vaults and savings in total cash but out of spending cash", () => {
    const result = summary([
      synced({ name: "Checking", providerSubtype: "checking", balance: 8_425.34 }),
      synced({ name: "Emergency vault", providerSubtype: "cash management", balance: 6_000 }),
      synced({ name: "Travel vault", providerSubtype: "cash management", balance: 1_250 }),
      synced({
        name: "Savings",
        providerSubtype: "savings",
        providerConnectionId: "item-other",
        balance: 15_200,
      }),
    ]);
    expect(result.cash.amount).toBeCloseTo(30_875.34, 2);
    expect(result.netWorth.amount).toBeCloseTo(30_875.34, 2);
    expect(result.spendingCash?.amount).toBeCloseTo(8_425.34, 2);
    expect(result.reserveCash?.amount).toBeCloseTo(22_450, 2);
    expect(result.spendingAssumptions).toEqual([]);
  });
  it("says it cannot tell spending cash when only unknown account types remain", () => {
    const unknown = synced({ name: "Mystery", providerSubtype: null, balance: 500 });
    const result = summary([unknown]);
    expect(result.cash.amount).toBe(500);
    expect(result.spendingCash).toMatchObject({
      amount: null,
      issues: [{ reason: "account_type", accountIds: [unknown.id] }],
    });
    expect(result.spendingAssumptions).toEqual([
      { accountId: unknown.id, name: "Mystery", assumption: "left_out_unknown_type" },
    ]);
  });
  it("retains cash when investment ownership is unresolved", () => {
    const result = summary([
      account(),
      account({
        name: "Portfolio",
        kind: "investment",
        ownershipType: "unknown",
        ownershipShare: null,
      }),
    ]);
    expect(result.cash.amount).toBe(100);
    expect(result.investments.amount).toBeNull();
    expect(result.netWorth.issues[0]?.reason).toBe("ownership");
  });
  it("preserves overdrafts, negative assets and liability credits with ownership shares", () => {
    const result = summary([
      account({ balance: -100 }),
      account({
        name: "Portfolio",
        kind: "investment",
        balance: -40,
        ownershipType: "joint",
        ownershipShare: 0.5,
      }),
      account({ name: "Card", kind: "debt", balance: -30 }),
    ]);
    expect(result.cash.amount).toBe(-100);
    expect(result.investments.amount).toBe(-20);
    expect(result.debt.amount).toBe(-30);
    expect(result.netWorth.amount).toBe(-90);
  });
  it("does not invent zeros, combine currencies or count duplicates", () => {
    expect(summary([]).netWorth.amount).toBeNull();
    expect(summary([account({ balance: null })]).cash.issues[0]?.reason).toBe("balance");
    expect(
      summary([account(), account({ name: "Euro", currencyCode: "EUR" })]).cash.issues[0]?.reason,
    ).toBe("currency");
    expect(summary([account(), account()]).cash.issues[0]?.reason).toBe("duplicate");
    expect(summary([account(), account({ includeInPlanning: false })]).cash.amount).toBe(100);
  });
  it("qualifies source recovery independently and reports absent categories as zero", () => {
    const stale = account({ name: "Card", kind: "debt" });
    stale.synchronization.state = "stale";
    const result = summary([account(), stale]);
    expect(result.cash.amount).toBe(100);
    expect(result.investments.amount).toBe(0);
    expect(result.debt.issues[0]?.reason).toBe("sync");
    stale.status = "needs_reauth";
    expect(summary([stale]).debt.issues[0]?.reason).toBe("reconnect");
  });
});
