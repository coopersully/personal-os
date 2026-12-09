import type { financeAccounts } from "@personal-os/database";
import { describe, expect, it } from "vitest";
import {
  certainFinanceAccountSupersessions,
  type FinanceItemHealth,
} from "./account-duplicate-service.js";

type Row = typeof financeAccounts.$inferSelect;

const row = (id: string, overrides: Partial<Row> = {}): Row =>
  ({
    id,
    provider: "plaid",
    status: "connected",
    providerItemRecordId: "item-live",
    providerInstitutionId: "ins_1",
    providerAccountMask: "1234",
    providerAccountName: "Everyday Checking",
    providerPersistentAccountId: null,
    syncErrorCode: null,
    supersededByAccountId: null,
    currencyCode: "USD",
    ...overrides,
  }) as Row;

const healthy: FinanceItemHealth = { syncState: "current", syncRecovery: null };
const items = new Map<string, FinanceItemHealth>([
  ["item-live", healthy],
  ["item-old", { syncState: "blocked", syncRecovery: "reconnect" }],
]);

describe("certainFinanceAccountSupersessions", () => {
  it("retires a stale copy on a dead connection in favour of the live one", () => {
    expect(
      certainFinanceAccountSupersessions(
        [row("b-live"), row("a-stale", { providerItemRecordId: "item-old" })],
        items,
      ),
    ).toEqual([{ staleId: "a-stale", liveId: "b-live" }]);
  });

  it("treats a legacy row with no Item, or a disconnected row, as stale", () => {
    expect(
      certainFinanceAccountSupersessions(
        [
          row("live"),
          row("legacy", { providerItemRecordId: null }),
          row("gone", { syncErrorCode: "finance_account_disconnected" }),
        ],
        items,
      ),
    ).toEqual([
      { staleId: "gone", liveId: "live" },
      { staleId: "legacy", liveId: "live" },
    ]);
  });

  it("leaves two live copies, two stale copies and different accounts alone", () => {
    expect(certainFinanceAccountSupersessions([row("one"), row("two")], items)).toEqual([]);
    expect(
      certainFinanceAccountSupersessions(
        [row("one", { providerItemRecordId: "item-old" }), row("two", { status: "needs_reauth" })],
        items,
      ),
    ).toEqual([]);
    expect(
      certainFinanceAccountSupersessions(
        [
          row("card"),
          row("other", { providerAccountName: "Rewards Card", providerItemRecordId: null }),
        ],
        items,
      ),
    ).toEqual([]);
  });

  it("never pairs across currencies, already-superseded rows or a live row with a twin", () => {
    expect(
      certainFinanceAccountSupersessions(
        [row("live"), row("stale", { providerItemRecordId: null, currencyCode: "CAD" })],
        items,
      ),
    ).toEqual([]);
    expect(
      certainFinanceAccountSupersessions(
        [row("live"), row("done", { providerItemRecordId: null, supersededByAccountId: "live" })],
        items,
      ),
    ).toEqual([]);
    expect(
      certainFinanceAccountSupersessions(
        [row("live-1"), row("live-2"), row("stale", { providerItemRecordId: null })],
        items,
      ),
    ).toEqual([]);
  });

  it("matches on the persistent account id even when names differ", () => {
    expect(
      certainFinanceAccountSupersessions(
        [
          row("live", { providerPersistentAccountId: "p-1", providerAccountName: "Checking" }),
          row("stale", {
            providerPersistentAccountId: "p-1",
            providerAccountName: "Old name",
            providerItemRecordId: "item-missing",
          }),
        ],
        items,
      ),
    ).toEqual([{ staleId: "stale", liveId: "live" }]);
  });

  it("ignores rows that are not Plaid", () => {
    expect(
      certainFinanceAccountSupersessions(
        [row("live"), row("manual", { provider: "manual", providerItemRecordId: null })],
        items,
      ),
    ).toEqual([]);
  });
});
