import { financePositionEvidenceSchema } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { buildFinancePosition, type PositionInput } from "./position.js";

const userId = "00000000-0000-4000-8000-000000000001";
const cashId = "00000000-0000-4000-8000-000000000002";
const debtId = "00000000-0000-4000-8000-000000000003";
const purchaseId = "00000000-0000-4000-8000-000000000004";
const base: PositionInput = {
  userId,
  asOf: "2026-09-18T12:00:00.000Z",
  scope: { accountIds: [cashId, debtId], from: "2026-09-01", through: "2026-09-18" },
  activitySource: { id: userId, revision: "activity-1" },
  accounts: [
    {
      id: cashId,
      balance: 10_000,
      currencyCode: "USD",
      includeInPlanning: true,
      provider: "manual",
      kind: "cash",
      ownershipShareBps: 10_000,
      ownershipType: "individual",
      reasons: [],
      source: { id: cashId, revision: "cash-1" },
    },
    {
      id: debtId,
      balance: -2_000,
      currencyCode: "USD",
      includeInPlanning: true,
      provider: "manual",
      kind: "debt",
      ownershipShareBps: 10_000,
      ownershipType: "individual",
      reasons: [],
      source: { id: debtId, revision: "debt-1" },
    },
  ],
  allocations: [],
  matches: [],
  relationships: [],
  reimbursements: [],
  transactions: [
    {
      id: purchaseId,
      accountId: cashId,
      userId,
      amount: 1_000,
      category: null,
      currencyCode: "USD",
      direction: "expense",
      pending: false,
      pendingTransactionId: null,
      providerDirection: "expense",
      providerTransactionId: null,
      reconciliationStatus: "not_applicable",
      transactionDate: "2026-09-12",
      transferGroupId: null,
    },
  ],
};
const reservation = (id: string) => ({
  cents: 1_000,
  currency: "USD" as const,
  quality: "verified" as const,
  reasons: [],
  sources: [{ id, revision: "reservation-1" }],
});

describe("qualified Finance position producer", () => {
  it("validates the landed contract and separates liabilities from assets", () => {
    const { position } = buildFinancePosition(base);
    expect(financePositionEvidenceSchema.safeParse(position).success).toBe(true);
    expect(position.cash).toMatchObject({ cents: 10_000, quality: "verified" });
    expect(position.debt.cents).toBe(-2_000);
    expect(position.netWorth.cents).toBe(12_000);
    expect(position.postedSpend.cents).toBe(1_000);
    expect(position.committed).toMatchObject({ cents: null, reasons: ["missing_commitments"] });
    expect(position.spendable).toMatchObject({
      cents: null,
      quality: "unavailable",
      reasons: ["missing_commitments", "missing_protection_policy"],
    });
  });
  it("reproduces a revision despite account order or later observation time", () => {
    const first = buildFinancePosition(base).position;
    const second = buildFinancePosition({
      ...base,
      asOf: "2026-09-18T13:00:00.000Z",
      accounts: [...base.accounts].reverse(),
      scope: { ...base.scope, accountIds: [...base.scope.accountIds].reverse() },
    }).position;
    expect(second.revision).toBe(first.revision);
  });
  it("changes the evidence revision when a dependent source revision changes", () => {
    expect(
      buildFinancePosition({ ...base, activitySource: { id: userId, revision: "corrected" } })
        .position.revision,
    ).not.toBe(buildFinancePosition(base).position.revision);
  });
  it("qualifies the affected stale source while another asset remains verified", () => {
    const accounts = base.accounts.map((account) =>
      account.id === cashId ? { ...account, reasons: ["stale_evidence" as const] } : account,
    );
    const { position } = buildFinancePosition({ ...base, accounts });
    expect(position.cash).toMatchObject({
      cents: 10_000,
      quality: "qualified",
      reasons: ["stale_evidence"],
    });
    expect(position.debt.quality).toBe("verified");
    expect(position.netWorth.quality).toBe("qualified");
  });
  it("does not certify a missing or unsupported balance", () => {
    for (const change of [{ balance: null }, { currencyCode: "EUR" }]) {
      const accounts = base.accounts.map((account) =>
        account.id === cashId ? { ...account, ...change } : account,
      );
      const { position } = buildFinancePosition({ ...base, accounts });
      expect(position.cash.cents).toBeNull();
      expect(position.netWorth.cents).toBeNull();
      expect(position.debt.cents).toBe(-2_000);
    }
  });
  it("withholds personal balances when ownership is unknown", () => {
    const accounts = base.accounts.map((account) =>
      account.id === cashId
        ? { ...account, ownershipShareBps: null, ownershipType: "unknown" as const }
        : account,
    );
    const { position } = buildFinancePosition({
      ...base,
      accounts,
      committed: reservation(purchaseId),
      protected: reservation(userId),
    });
    expect(position.cash).toMatchObject({
      cents: null,
      quality: "unavailable",
      reasons: ["incomplete_evidence"],
    });
    expect(position.spendable.cents).toBeNull();
  });
  it("excludes removed planning accounts and out-of-period postings", () => {
    const accounts = base.accounts.map((account) => ({
      ...account,
      includeInPlanning: account.id !== debtId,
    }));
    const transactions = base.transactions.map((transaction) => ({
      ...transaction,
      transactionDate: "2026-08-31",
    }));
    const { position } = buildFinancePosition({ ...base, accounts, transactions });
    expect(position.netWorth.cents).toBe(10_000);
    expect(position.postedSpend.cents).toBe(0);
  });
  it("requires source evidence instead of declaring an empty position verified", () => {
    const { position } = buildFinancePosition({ ...base, accounts: [], transactions: [] });
    expect(position.cash.cents).toBeNull();
    expect(position.postedSpend).toMatchObject({
      cents: null,
      quality: "unavailable",
      reasons: ["source_unavailable"],
    });
  });
  it("uses only the landed reason codes for invalidated allocation evidence", () => {
    const { position } = buildFinancePosition({
      ...base,
      allocations: [
        {
          id: userId,
          transactionId: purchaseId,
          amount: 1_000,
          state: "invalidated",
          treatment: "personal",
        },
      ],
    });
    expect(position.postedSpend).toMatchObject({
      cents: 0,
      quality: "qualified",
      reasons: ["unresolved_allocation"],
    });
  });
  it("subtracts disjoint evidenced reservations once and blocks overlapping reservations", () => {
    const { position } = buildFinancePosition({
      ...base,
      committed: reservation(purchaseId),
      protected: reservation(userId),
    });
    expect(position.spendable).toMatchObject({ cents: 8_000, quality: "verified" });
    const overlap = buildFinancePosition({
      ...base,
      committed: reservation(purchaseId),
      protected: reservation(purchaseId),
    }).position;
    expect(overlap.spendable).toMatchObject({
      cents: null,
      quality: "unavailable",
      reasons: ["incomplete_evidence"],
    });
  });
  it("starts spendable from spending accounts and keeps vaults in cash and net worth", () => {
    const vault = (id: string, balance: number) => ({
      ...(base.accounts[0] as PositionInput["accounts"][number]),
      id,
      balance,
      provider: "plaid",
      providerSubtype: "cash management",
      connectionId: "item-sofi",
      source: { id, revision: `${id}-1` },
    });
    const vaultA = "00000000-0000-4000-8000-000000000010";
    const vaultB = "00000000-0000-4000-8000-000000000011";
    const accounts = [
      {
        ...(base.accounts[0] as PositionInput["accounts"][number]),
        provider: "plaid",
        providerSubtype: "checking",
        connectionId: "item-sofi",
      },
      vault(vaultA, 600_000),
      vault(vaultB, 125_000),
      base.accounts[1] as PositionInput["accounts"][number],
    ];
    const { position } = buildFinancePosition({
      ...base,
      scope: { ...base.scope, accountIds: [cashId, debtId, vaultA, vaultB] },
      accounts,
      committed: reservation(purchaseId),
      protected: reservation(userId),
    });
    expect(financePositionEvidenceSchema.safeParse(position).success).toBe(true);
    expect(position.cash.cents).toBe(735_000);
    expect(position.spendingCash).toMatchObject({ cents: 10_000, quality: "verified" });
    expect(position.netWorth.cents).toBe(737_000);
    expect(position.spendable).toMatchObject({ cents: 8_000, quality: "verified" });
  });
  it("qualifies spendable when it guessed which account is spent from", () => {
    const { position } = buildFinancePosition({
      ...base,
      accounts: [
        {
          ...(base.accounts[0] as PositionInput["accounts"][number]),
          provider: "plaid",
          providerSubtype: "cash management",
          connectionId: "item-broker",
        },
        base.accounts[1] as PositionInput["accounts"][number],
      ],
      committed: reservation(purchaseId),
      protected: reservation(userId),
    });
    expect(position.spendingCash).toMatchObject({
      cents: 10_000,
      quality: "qualified",
      reasons: ["incomplete_evidence"],
    });
    // 10,000 spending cash less two 1,000 reservations, qualified by the guess.
    expect(position.spendable).toMatchObject({
      cents: 8_000,
      quality: "qualified",
      reasons: ["incomplete_evidence"],
    });
  });
  it("qualifies spendable by nohmi's estimate of a person fact without withholding it", () => {
    const { position } = buildFinancePosition({
      ...base,
      committed: {
        ...reservation(purchaseId),
        quality: "qualified",
        reasons: ["inferred_person_fact"],
      },
      protected: reservation(userId),
    });
    expect(position.spendable).toMatchObject({
      cents: 8_000,
      quality: "qualified",
      reasons: ["inferred_person_fact"],
    });
  });
  it("keeps pending exposure separate and qualified", () => {
    const { position } = buildFinancePosition({
      ...base,
      transactions: base.transactions.map((transaction) => ({ ...transaction, pending: true })),
    });
    expect(position.postedSpend.cents).toBe(0);
    expect(position.pendingExposure).toMatchObject({
      cents: 1_000,
      quality: "qualified",
      reasons: ["pending_transactions"],
    });
  });
  it("rejects malformed scopes, boundary references, and unsafe integer amounts", () => {
    expect(() =>
      buildFinancePosition({ ...base, scope: { ...base.scope, from: "2026-09-19" } }),
    ).toThrow();
    expect(() =>
      buildFinancePosition({ ...base, activitySource: { id: "not-a-uuid", revision: "x" } }),
    ).toThrow();
    expect(() =>
      buildFinancePosition({
        ...base,
        accounts: base.accounts.map((account) => ({
          ...account,
          balance: Number.MAX_SAFE_INTEGER + 1,
        })),
      }),
    ).toThrow();
  });
  it("retains off-period transfer evidence without recognizing its spend twice", () => {
    const expense = base.transactions[0];
    if (!expense) throw new Error("Fixture missing.");
    const result = buildFinancePosition({
      ...base,
      relationships: [
        {
          id: cashId,
          eventId: debtId,
          eventUserId: userId,
          createdAt: base.asOf,
          provenance: { actorType: "user" },
          provenanceValidated: true,
          relationship: "transfer",
          transactionIds: [purchaseId, debtId],
          userId,
        },
      ],
      transactions: [
        expense,
        {
          ...expense,
          id: debtId,
          accountId: debtId,
          direction: "income",
          providerDirection: "income",
          transactionDate: "2026-08-31",
        },
      ],
    });
    expect(result.position.postedSpend).toMatchObject({ cents: 0, quality: "verified" });
  });
  it("retains a repayment leg across accounts while counting only the scoped purchase", () => {
    const charge = base.transactions[0];
    if (!charge) throw new Error("Missing charge");
    const selected = (id: string) =>
      buildFinancePosition({
        ...base,
        scope: { ...base.scope, accountIds: [id] },
        transactions: [
          charge,
          {
            ...charge,
            accountId: debtId,
            id: "receipt",
            amount: 250,
            direction: "income",
            providerDirection: "income",
          },
          { ...charge, accountId: debtId, id: "unrelated", amount: 7000 },
        ],
        relationships: [
          {
            id: cashId,
            eventId: debtId,
            eventUserId: userId,
            createdAt: base.asOf,
            provenance: { actorType: "user" },
            provenanceValidated: true,
            relationship: "reimbursement",
            transactionIds: [charge.id, "receipt"],
            userId,
          },
        ],
      }).activity;
    expect(selected(cashId)).toMatchObject({
      postedSpendCents: 750,
      observedIncomeCents: 0,
      reimbursementReceivedCents: 250,
    });
    expect(selected(debtId)).toMatchObject({
      postedSpendCents: 7000,
      observedIncomeCents: 0,
      reimbursementReceivedCents: 0,
    });
  });
  it("does not qualify this period with invalidated allocations from an earlier period", () => {
    const transactions = base.transactions.map((transaction) => ({
      ...transaction,
      transactionDate: "2026-08-31",
    }));
    const result = buildFinancePosition({
      ...base,
      transactions,
      allocations: [
        {
          id: userId,
          transactionId: purchaseId,
          amount: 1_000,
          treatment: "personal",
          state: "invalidated",
        },
      ],
    });
    expect(result.position.postedSpend).toMatchObject({ cents: 0, quality: "verified" });
  });
  it("does not turn a pending repayment relationship into received cash", () => {
    const expense = base.transactions[0];
    if (!expense) throw new Error("Fixture missing.");
    const result = buildFinancePosition({
      ...base,
      relationships: [
        {
          id: cashId,
          eventId: debtId,
          eventUserId: userId,
          createdAt: base.asOf,
          provenance: { actorType: "user" },
          provenanceValidated: true,
          relationship: "reimbursement",
          transactionIds: [purchaseId, debtId],
          userId,
        },
      ],
      transactions: [
        expense,
        { ...expense, id: debtId, direction: "income", providerDirection: "income", pending: true },
      ],
    });
    expect(result.position.postedSpend.cents).toBe(1_000);
    expect(result.activity.reimbursementReceivedCents).toBe(0);
  });
  it("retains ownership-source revisions in posted-spend evidence even when cents do not change", () => {
    const first = buildFinancePosition(base).position;
    const second = buildFinancePosition({
      ...base,
      accounts: base.accounts.map((account) => ({
        ...account,
        source: { ...account.source, revision: "ownership-confirmed-again" },
      })),
    }).position;
    expect(second.postedSpend.cents).toBe(first.postedSpend.cents);
    expect(second.postedSpend.sources).not.toEqual(first.postedSpend.sources);
  });

  it("keeps reimbursements for excluded activity out while qualifying orphaned ones", () => {
    const expense = base.transactions[0];
    if (!expense) throw new Error("Fixture missing.");
    const outsideId = "00000000-0000-4000-8000-000000000010";
    const reimbursement = (id: string, allocationId: string) => ({
      id,
      allocationId,
      expectedAmount: 400,
      receivedAmount: 0,
      status: "expected" as const,
    });
    const result = buildFinancePosition({
      ...base,
      allocations: [
        {
          id: "allocation-in-scope",
          transactionId: purchaseId,
          amount: 1_000,
          treatment: "reimbursable",
          state: "active",
        },
        {
          id: "allocation-outside",
          transactionId: outsideId,
          amount: 1_000,
          treatment: "reimbursable",
          state: "active",
        },
      ],
      reimbursements: [
        reimbursement("reimbursement-in-scope", "allocation-in-scope"),
        reimbursement("reimbursement-outside", "allocation-outside"),
        reimbursement("reimbursement-orphaned", "allocation-missing"),
      ],
      transactions: [
        expense,
        { ...expense, id: outsideId, accountId: "00000000-0000-4000-8000-000000000011" },
      ],
    });
    expect(result.activity.reimbursementExpectedCents).toBe(400);
    expect(result.activity.qualifications).toEqual([
      { code: "reimbursement_allocation_unresolved", sourceIds: ["reimbursement-orphaned"] },
    ]);
  });
});

describe("cash available before other reservations", () => {
  it.each([
    ["included", 50_000],
    ["not_included", 60_000],
  ] as const)("reserves a pending debit once when it is %s", (reflection, balance) => {
    const input = {
      ...base,
      accounts: base.accounts.map((row) => (row.id === cashId ? { ...row, balance } : row)),
      transactions: base.transactions.map((row) => ({
        ...row,
        amount: 10_000,
        providerTransactionId: "hold",
        pending: true,
      })),
      pendingReservations: new Map([
        [
          purchaseId,
          {
            cents: reflection === "included" ? 0 : 10_000,
            basisId: "basis-1",
            reflection,
          },
        ],
      ]),
      committed: { ...reservation(purchaseId), cents: 0 },
      protected: { ...reservation(userId), cents: 0 },
    };
    const result = buildFinancePosition(input).position;
    expect(result.pendingExposure.cents).toBe(10_000);
    expect(result.spendable).toMatchObject({ cents: 50_000, quality: "qualified" });
    const refreshed = buildFinancePosition({
      ...input,
      pendingReservations: new Map(
        [...input.pendingReservations].map(([id, row]) => [id, { ...row, basisId: "basis-2" }]),
      ),
    }).position;
    expect(refreshed.pendingExposure).toEqual(result.pendingExposure);
    expect(refreshed.revision).not.toEqual(result.revision);
    expect(
      buildFinancePosition({ ...input, pendingReservations: null }).position.spendable,
    ).toMatchObject({
      cents: null,
      quality: "unavailable",
      reasons: expect.arrayContaining(["incomplete_evidence"]),
    });
  });
});

it("keeps a supplied floor intact and qualifies conflicts instead of authorizing room", () => {
  const input = { ...base, committed: reservation(purchaseId), protected: reservation(userId) };
  for (const [cents, room] of [
    [500, 8_000],
    [1_000, 8_000],
    [2_000, 7_000],
    [null, null],
  ] as const) {
    const { position } = buildFinancePosition({
      ...input,
      basisFloor: { cents, revision: "basis-v1" },
    });
    expect(position.protected).toEqual(input.protected);
    expect(position.spendable).toMatchObject({
      cents: room,
      quality: room === null ? "unavailable" : cents === 1_000 ? "verified" : "qualified",
    });
  }
  const [account] = base.accounts;
  if (!account) throw new Error("Missing fixture");
  const { position } = buildFinancePosition({
    ...input,
    accounts: [
      ...base.accounts,
      { ...account, id: purchaseId, source: { id: purchaseId, revision: "outside" } },
    ],
  });
  expect(position.protected).toMatchObject({ cents: null, sources: [] });
  expect(position.committed.cents).toBeNull();
  expect(position.spendable.cents).toBeNull();
});
