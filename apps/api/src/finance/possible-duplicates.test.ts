import { describe, expect, it } from "vitest";
import {
  countPossibleDuplicates,
  isPossibleDuplicate,
  possibleDuplicateGroups,
  possibleDuplicateKey,
} from "./possible-duplicates.js";

const row = {
  accountId: "account-1",
  amount: 1_299,
  direction: "debit",
  merchant: "Corner Cafe",
  transactionDate: "2026-12-01",
};

describe("possible duplicates", () => {
  it("groups same-day matching charges once, whatever the merchant spelling", () => {
    const rows = [
      row,
      { ...row, merchant: "CORNER CAFE" },
      { ...row, amount: 500 },
      { ...row, accountId: "account-2" },
    ];
    const groups = possibleDuplicateGroups(rows);
    expect(countPossibleDuplicates(groups)).toBe(1);
    expect(rows.filter((item) => isPossibleDuplicate(item, groups))).toHaveLength(2);
  });

  it("never treats transfers or routine repeat merchants as duplicates", () => {
    const rows = [
      { ...row, direction: "transfer" },
      { ...row, direction: "transfer" },
      { ...row, merchant: "MTA" },
      { ...row, merchant: "mta" },
      { ...row, merchant: "Venmo" },
      { ...row, merchant: "Venmo" },
    ];
    const groups = possibleDuplicateGroups(rows);
    expect(countPossibleDuplicates(groups)).toBe(0);
    expect(possibleDuplicateKey(rows[0] as typeof row)).toBeNull();
    expect(rows.some((item) => isPossibleDuplicate(item, groups))).toBe(false);
  });
});
