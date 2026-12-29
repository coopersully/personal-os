import { expect, it } from "vitest";
import { formatTransactionAmount } from "./format";

it("preserves bank direction for transfers and labels an unsigned magnitude explicitly", () => {
  const transfer = { direction: "transfer", currencyCode: "USD", amount: 20 } as const;
  expect(formatTransactionAmount({ ...transfer, providerDirection: "expense" })).toBe("−$20.00");
  expect(formatTransactionAmount({ ...transfer, providerDirection: "income" })).toBe("+$20.00");
  expect(formatTransactionAmount(transfer)).toBe("$20.00 · Direction unknown");
  expect(formatTransactionAmount({ ...transfer, providerDirection: undefined })).toBe(
    "$20.00 · Direction unknown",
  );
  expect(formatTransactionAmount({ ...transfer, currencyCode: null })).toBe(
    "20.00 · Currency unknown · Direction unknown",
  );
});
