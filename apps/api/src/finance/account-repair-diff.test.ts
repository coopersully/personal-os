import type { PlaidTransactionSnapshot } from "@personal-os/connectors";
import { emptyFinanceAccountRepairFindings } from "@personal-os/domain";
import { diffRepairWindow, exactCents, type RepairLedgerRow } from "./account-repair-diff.js";

const window = { start: "2026-01-01", end: "2026-01-14", complete: true };
function remote(id: string, overrides: Partial<PlaidTransactionSnapshot> = {}) {
  return {
    accountId: "remote-account",
    amount: 12.5,
    currencyCode: "USD",
    date: "2026-01-05",
    merchantName: "Corner Store",
    name: "CORNER STORE 123",
    pending: false,
    pendingTransactionId: null,
    personalFinanceCategory: {
      confidenceLevel: "HIGH",
      detailed: "FOOD",
      primary: "FOOD_AND_DRINK",
    },
    transactionId: id,
    ...overrides,
  } satisfies PlaidTransactionSnapshot;
}
let counter = 0;
function row(providerId: string | null, overrides: Partial<RepairLedgerRow> = {}): RepairLedgerRow {
  counter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`,
    amount: 1250,
    contextualRevision: 3n,
    currencyCode: "USD",
    merchant: "Corner Store",
    pending: false,
    pendingTransactionId: null,
    providerDirection: "expense",
    providerTransactionId: providerId,
    transactionDate: "2026-01-05",
    ...overrides,
  };
}
function diff(remoteRows: PlaidTransactionSnapshot[], ledger: RepairLedgerRow[], options = window) {
  const findings = emptyFinanceAccountRepairFindings();
  diffRepairWindow({ findings, remote: remoteRows, ledger, window: options });
  return findings;
}

describe("account repair window diff", () => {
  it("reports nothing when the bank and ledger agree", () => {
    expect(diff([remote("a")], [row("a")])).toEqual(emptyFinanceAccountRepairFindings());
  });

  it("never saves a provider id the preview cannot hold, and treats an empty predecessor as none", () => {
    const findings = diff(
      [
        remote("x".repeat(257)),
        remote("orphan", { pendingTransactionId: "p".repeat(257) }),
        remote("plain", { pendingTransactionId: "" }),
      ],
      [],
    );
    expect(
      findings.missing.map((item) => [item.providerTransactionId, item.pendingTransactionId]),
    ).toEqual([["plain", null]]);
  });

  it("proposes the bank's posted rows the ledger lacks, keeping what the insert needs", () => {
    const findings = diff([remote("new", { amount: -40, merchantName: null })], []);
    expect(findings.missing).toEqual([
      {
        providerTransactionId: "new",
        pendingTransactionId: null,
        date: "2026-01-05",
        amountCents: 4000,
        direction: "income",
        currencyCode: "USD",
        merchant: "CORNER STORE 123",
        sourceAmount: -40,
        category: { primary: "FOOD_AND_DRINK", detailed: "FOOD", confidenceLevel: "HIGH" },
      },
    ]);
  });

  it("skips pending, zero, inexact and unsupported-currency additions honestly", () => {
    const findings = diff(
      [
        remote("pending", { pending: true }),
        remote("zero", { amount: 0 }),
        remote("inexact", { amount: 1.234 }),
        remote("currency", { currencyCode: "ZZZ", personalFinanceCategory: null }),
      ],
      [],
    );
    expect(findings.pendingSkipped).toBe(1);
    expect(findings.missing.map((item) => item.providerTransactionId)).toEqual(["currency"]);
    expect(findings.missing[0]).toMatchObject({ currencyCode: null, category: null });
  });

  it("treats a pending row the bank has posted as ordinary sync work", () => {
    const pending = row("pending-id", { pending: true });
    const replaced = row("other", { pendingTransactionId: "posted-2" });
    const findings = diff(
      [remote("posted", { pendingTransactionId: "pending-id" }), remote("posted-2")],
      [pending, replaced],
    );
    expect(findings).toEqual(emptyFinanceAccountRepairFindings());
  });

  it("fills in only missing direction and currency on otherwise matching rows", () => {
    const missingBoth = row("a", { currencyCode: null, providerDirection: null });
    const missingCurrency = row("b", { currencyCode: null, contextualRevision: "7" });
    const findings = diff(
      [remote("a"), remote("b", { amount: -12.5 })],
      [missingBoth, missingCurrency],
    );
    expect(findings.fillIns).toEqual([
      {
        transactionId: missingBoth.id,
        transactionRevision: "3",
        date: "2026-01-05",
        currencyCode: "USD",
        providerDirection: "expense",
      },
    ]);
    // b's stored direction (expense) contradicts the bank (income): a conflict, never a fill-in.
    expect(findings.conflicts).toEqual([
      expect.objectContaining({ transactionId: missingCurrency.id, field: "direction" }),
    ]);
  });

  it("does not fill in when the bank lacks a usable fact", () => {
    const target = row("a", { currencyCode: null, providerDirection: null });
    expect(diff([remote("a", { currencyCode: null })], [target]).fillIns).toEqual([]);
  });

  it("reports every changed fact as a conflict and never as a fill-in", () => {
    const changed = row("a", { amount: 999, transactionDate: "2026-01-04", currencyCode: "CAD" });
    const findings = diff([remote("a")], [changed]);
    expect(findings.conflicts.map((item) => item.field)).toEqual(["amount", "date", "currency"]);
    expect(findings.conflicts[0]).toMatchObject({ ledger: "999", bank: "1250" });
    expect(findings.fillIns).toEqual([]);
  });

  it("lists ledger rows the bank no longer returns only for a complete window", () => {
    const gone = row("gone");
    const manual = row(null);
    const pending = row("pending", { pending: true });
    const outside = row("outside", { transactionDate: "2026-02-01" });
    expect(diff([], [gone, manual, pending, outside]).notReturned).toEqual([
      { transactionId: gone.id, date: "2026-01-05", amountCents: 1250, merchant: "Corner Store" },
    ]);
    expect(diff([], [gone], { ...window, complete: false }).notReturned).toEqual([]);
  });

  it("caps each list and marks the preview truncated", () => {
    const many = Array.from({ length: 501 }, (_, index) => remote(`m-${index}`));
    const findings = diff(many, []);
    expect(findings.missing).toHaveLength(500);
    expect(findings.truncated).toBe(true);
  });

  it("only accepts whole cents", () => {
    expect(exactCents(-12.5)).toBe(1250);
    expect(exactCents(0.1 + 0.2)).toBe(30);
    expect(exactCents(1.001)).toBeNull();
  });
});
