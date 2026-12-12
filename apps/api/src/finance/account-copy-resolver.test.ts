import type { financeAccounts } from "@personal-os/database";
import { describe, expect, it } from "vitest";
import {
  financeAccountCopyMatches,
  isFinanceAccountKeeper,
  isStaleFinanceAccountCopy,
  planFinanceAccountCopyMerges,
} from "./account-copy-resolver.js";

type Row = typeof financeAccounts.$inferSelect;
const userId = "00000000-0000-4000-8000-000000000001";
const synced = new Date("2026-12-06T17:32:38.574Z");

function row(id: string, overrides: Partial<Row> = {}): Row {
  return {
    balance: 0,
    confirmedRole: null,
    contextualRevision: 1n,
    createdAt: synced,
    currencyCode: "USD",
    encryptedCredentials: null,
    id,
    includeInPlanning: true,
    institution: "Plaid",
    kind: "debt",
    kindSource: "provider",
    lastSyncAttemptAt: null,
    lastSyncedAt: null,
    mergedIntoAccountId: null,
    name: "Discover it chrome Card",
    nextSyncAt: null,
    notes: null,
    ownershipShareBps: null,
    ownershipType: "unknown",
    parentAccountId: null,
    provider: "plaid",
    providerAccountId: `remote-${id}`,
    providerAccountMask: "5136",
    providerAccountName: "Discover it chrome Card",
    providerInstitutionId: "ins_33",
    providerItemId: null,
    providerItemRecordId: null,
    providerPersistentAccountId: null,
    providerSubtype: "credit card",
    providerType: "credit",
    purposeCategoryId: null,
    status: "needs_reauth",
    syncClaimExpiresAt: null,
    syncClaimId: null,
    syncCursor: null,
    syncError: null,
    syncErrorCategory: null,
    syncErrorCode: null,
    syncFailureCount: 0,
    syncRecovery: null,
    syncState: "blocked",
    updatedAt: synced,
    userId,
    ...overrides,
  };
}

const live = (id: string, overrides: Partial<Row> = {}) =>
  row(id, {
    lastSyncedAt: synced,
    providerAccountMask: "5136",
    providerInstitutionId: "ins_33",
    providerItemRecordId: `item-${id}`,
    status: "connected",
    syncState: "current",
    ...overrides,
  });

describe("Finance account copy resolver planning", () => {
  it("folds provider-identified legacy, disconnected and excluded copies into the live card", () => {
    const keeper = live("live");
    const rows = [
      keeper,
      row("legacy-jul", { kindSource: "user", providerType: null, providerSubtype: null }),
      row("disconnected-aug", { syncErrorCode: "finance_account_disconnected" }),
      row("excluded-oct", {
        includeInPlanning: false,
        providerAccountMask: "5136",
        syncErrorCode: "finance_account_disconnected",
      }),
    ];
    expect(planFinanceAccountCopyMerges(rows)).toEqual({
      ambiguousCopyIds: [],
      merges: [
        { copyId: "legacy-jul", keepId: "live" },
        { copyId: "disconnected-aug", keepId: "live" },
        { copyId: "excluded-oct", keepId: "live" },
      ],
    });
  });

  it("never merges into a connection that has not finished its first sync", () => {
    const fresh = live("fresh", { lastSyncedAt: null, syncState: "stale" });
    expect(isFinanceAccountKeeper(fresh)).toBe(false);
    expect(isStaleFinanceAccountCopy(fresh)).toBe(false);
    expect(planFinanceAccountCopyMerges([fresh, row("old")]).merges).toEqual([]);
  });

  it("keeps two distinct cards at one bank apart", () => {
    const rows = [live("card-a"), row("card-b", { providerAccountMask: "9999" })];
    expect(planFinanceAccountCopyMerges(rows)).toEqual({ ambiguousCopyIds: [], merges: [] });
  });

  it("asks when two live cards share bank, name and last four", () => {
    const rows = [live("one"), live("two"), row("old", { providerAccountMask: "5136" })];
    expect(planFinanceAccountCopyMerges(rows)).toEqual({ ambiguousCopyIds: ["old"], merges: [] });
  });

  it("asks when a mask-less copy sits beside another same-named card", () => {
    const rows = [
      live("live"),
      row("other-card", { providerAccountMask: "1111" }),
      row("old", { providerAccountMask: null }),
    ];
    const plan = planFinanceAccountCopyMerges(rows);
    expect(plan.ambiguousCopyIds).toEqual(["old"]);
    expect(plan.merges).toEqual([]);
  });

  it("rejects conflicting provider evidence and requires a shared name", () => {
    const keeper = live("live", { providerPersistentAccountId: "persistent-a" });
    expect(
      financeAccountCopyMatches(row("p", { providerPersistentAccountId: "persistent-b" }), keeper),
    ).toBe(false);
    expect(
      financeAccountCopyMatches(
        row("p", { providerPersistentAccountId: "persistent-a", name: "Renamed" }),
        keeper,
      ),
    ).toBe(true);
    const plain = live("plain");
    expect(financeAccountCopyMatches(row("i", { providerInstitutionId: "ins_9" }), plain)).toBe(
      false,
    );
    expect(financeAccountCopyMatches(row("k", { kind: "cash" }), plain)).toBe(false);
    expect(financeAccountCopyMatches(row("c", { currencyCode: "CAD" }), plain)).toBe(false);
    expect(
      financeAccountCopyMatches(
        row("n", { name: "Checking", providerAccountName: "Checking" }),
        plain,
      ),
    ).toBe(false);
    expect(
      financeAccountCopyMatches(
        row("m", { providerAccountMask: "5136" }),
        live("no-mask", { providerAccountMask: null }),
      ),
    ).toBe(false);
    expect(financeAccountCopyMatches(row("u", { userId: "someone-else" }), plain)).toBe(false);
    expect(financeAccountCopyMatches(plain, plain)).toBe(false);
  });

  it("requires provider evidence even with only one keeper", () => {
    const keeper = live("live", { providerPersistentAccountId: "same" });
    for (const overrides of [
      { providerAccountMask: null },
      { providerInstitutionId: null },
      { providerAccountName: null },
      { providerPersistentAccountId: "same", providerAccountMask: "0000" },
      { providerPersistentAccountId: "same", providerInstitutionId: "another" },
      { providerPersistentAccountId: "same", providerAccountName: "another" },
    ])
      expect(financeAccountCopyMatches(row("old", overrides), keeper)).toBe(false);
    expect(
      planFinanceAccountCopyMerges([keeper, live("pending", { syncState: "stale" }), row("old")])
        .merges,
    ).toEqual([]);
  });

  it("never moves visible history to an excluded keeper", () => {
    expect(
      planFinanceAccountCopyMerges([live("live", { includeInPlanning: false }), row("old")]).merges,
    ).toEqual([]);
  });

  it("leaves manual and already merged rows alone", () => {
    const rows = [
      live("live"),
      row("manual", { provider: "manual", status: "manual" }),
      row("merged", { mergedIntoAccountId: "live" }),
    ];
    expect(planFinanceAccountCopyMerges(rows).merges).toEqual([]);
  });
});
