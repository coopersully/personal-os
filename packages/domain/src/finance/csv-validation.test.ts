import { expect, it } from "vitest";
import { previewFinanceCsv } from "./csv.js";

it.each([
  ["Date,Amount,amount", "2026-11-28,1,2", "same heading"],
  ["Date,Amount", "2026-11-28,1,2", "extra columns"],
  ["Date,Amount,Type", "2026-11-28,1,Deposit debit", "conflicting payment directions"],
  ["Date,Amount,Merchant", "2026-11-28,1," + "M".repeat(241), "supported field length"],
  ["Date,Amount,Note", "2026-11-28,1," + "N".repeat(4001), "supported field length"],
  ["Date,Amount,ID", "2026-11-28,1," + "X".repeat(513), "supported field length"],
  ["Date,Amount,ID", "2026-11-28,1,same\n2026-11-28,2,same", "reuses a transaction ID"],
])("rejects %s before admission (case %#)", (header, body, issue) => {
  expect(previewFinanceCsv("zelle", header + "\n" + body, "USD")).toEqual({
    problem: expect.stringContaining(issue),
  });
});
