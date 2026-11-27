import { expect, it } from "vitest";
import { isExpoFinanceRoute } from "./web-route";

it("keeps Finance's specialist and supported detail views on Expo", () => {
  for (const [path, query] of [
    ["/finances", ""],
    ["/finances/chat", ""],
    ["/finances/accounts", "?accountSearch=cash"],
    ["/finances/plan", "?view=Cash+flow"],
    ["/finances/spending", "?period=month&mode=Transactions"],
  ] as const)
    expect(isExpoFinanceRoute(path, query)).toBe(true);
});
it("preserves recovery, reference, bulk, and expanded browser views", () => {
  for (const [path, query] of [
    ["/finances/chat", "?message=abc"],
    ["/finances", "?review=open"],
    ["/finances/plan", "?financeTask=approve"],
    ["/finances/spending", "?period=year"],
    ["/finances/accounts", "?layout=expanded"],
    ["/finances/transactions", ""],
  ] as const)
    expect(isExpoFinanceRoute(path, query)).toBe(false);
});
