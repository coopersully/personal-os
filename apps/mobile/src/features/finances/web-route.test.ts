import { expect, it } from "vitest";
import { expandedFinanceRoute, expoFinanceAlias, isExpoFinanceRoute } from "./web-route";

const id = "10000000-0000-4000-8000-000000000001";

it.each([
  ["/finances/plan", "?view=Cash+flow", "/finances/cashflow?layout=expanded"],
  ["/finances/plan/", "?view=Wealth", "/finances/wealth?layout=expanded"],
  ["/finances/plan", "?view=Budget", "/finances/plan?layout=expanded"],
  [
    "/finances/transactions",
    `?transactionId=${id}`,
    `/finances/transactions?transactionId=${id}&layout=expanded`,
  ],
  [
    "/finances/accounts",
    "?accountSearch=Chase",
    "/finances/accounts?accountSearch=Chase&layout=expanded",
  ],
  ["/finances/assistant", "?view=Activity", null],
])("opens the matching detailed view for %s%s", (path, search, target) => {
  expect(expandedFinanceRoute(path, search)).toBe(target);
});

it("reopens only valid scopes from a spending drilldown", () => {
  const origin = JSON.stringify({
    scope: {
      from: "2026-11-01",
      through: "2026-11-30",
      timezone: "America/New_York",
      accountIds: [id],
      categoryIds: null,
      basis: "personal_cost",
      includePending: false,
      subtractRefunds: true,
    },
  });
  expect(
    isExpoFinanceRoute(
      "/finances/spending",
      new URLSearchParams({ origin, period: "month", mode: "Summary" }).toString(),
    ),
  ).toBe(true);
  expect(isExpoFinanceRoute("/finances/spending", "?origin=invalid")).toBe(false);
  expect(isExpoFinanceRoute("/finances/spending", "?origin={}")).toBe(false);
});

it("keeps Finance's specialist and supported detail views on Expo", () => {
  for (const [path, query] of [
    ["/finances", ""],
    ["/finances/chat", ""],
    ["/finances/chat", `?message=${id}`],
    ["/finances/accounts", "?accountSearch=cash"],
    ["/finances/plan", "?view=Cash+flow"],
    ["/finances/plan", "?view=Wealth"],
    ["/finances/spending", "?period=month&mode=Transactions"],
    ["/finances/spending", "?period=custom&mode=Summary"],
    ["/finances/assistant", ""],
    ["/finances/assistant", "?view=Activity"],
    ["/finances/assistant", `?view=Conversation&transactionId=${id}`],
    ["/finances/transactions", `?transactionId=${id}`],
    // The ledger with the filters it honors (NOH-155); `ledger-url.test.ts` covers each key.
    ["/finances/transactions", ""],
    ["/finances/transactions", `?search=coffee&accountId=${id}&reviewState=needs_review`],
    ["/finances/transactions", `?transactionId=${id}&sortBy=amount&pending=posted`],
  ] as const)
    expect(isExpoFinanceRoute(path, query), `${path}${query}`).toBe(true);
});
it("preserves recovery, reference, bulk, and expanded browser views", () => {
  for (const [path, query] of [
    ["/finances/chat", "?message=abc"],
    ["/finances/chat", `?message=${id}&message=${id}`],
    ["/finances", "?review=open"],
    ["/finances/plan", "?financeTask=approve"],
    ["/finances/spending", "?period=year"],
    ["/finances/spending", "?period=week&period=month"],
    ["/finances/accounts", "?layout=expanded"],
    ["/finances/assistant", "?view=Settings"],
    ["/finances/assistant", "?transactionId=nope"],
    // The ledger's tools, cards and exact spending evidence stay with the compatibility renderer.
    ["/finances/transactions", "?transactionId=nope"],
    ["/finances/transactions", "?checks=1"],
    ["/finances/transactions", `?review=finance-action:${id}`],
    ["/finances/transactions", `?transactionId=${id}&layout=expanded`],
    ["/finances/transactions", `?transactionId=${id}&transactionId=${id}`],
    ["/finances/transactions", "?import=1"],
  ] as const)
    expect(isExpoFinanceRoute(path, query), `${path}${query}`).toBe(false);
});

it("opens Finance review and notification links on their Expo screens (NOH-163)", () => {
  // The screen parameters are the ones `FinanceConversationReference`, `FinanceReviewsScreen`
  // and `FinanceAssistantScreen` read (covered in screens.test.tsx and reviews.test.tsx).
  for (const [path, query, screen] of [
    [
      "/finances",
      `?review=finance-contextual%3A${id}`,
      `/finance-chat-reference?id=${id}&kind=contextual_question`,
    ],
    [
      "/finances",
      `?review=finance-review:${id}`,
      `/finance-chat-reference?id=${id}&kind=review_case`,
    ],
    [
      "/finances",
      `?review=finance-action:${id}`,
      `/finances/assistant?view=For+you&review=finance-action%3A${id}`,
    ],
    ["/finances", "?review=open", "/finances/assistant?view=For+you"],
    ["/finances/activity", "", "/finances/assistant?view=Activity"],
    ["/finances/reviews", "", "/finances"],
    [`/finances/reviews/${id}`, "", `/finance-reviews?view=period&id=${id}`],
  ] as const)
    expect(expoFinanceAlias(path, query), `${path}${query}`).toBe(screen);
  for (const [path, query] of [
    ["/finances", ""],
    ["/finances", "?review=finance-budget:plan"],
    ["/finances", "?review=finance-contextual:nope"],
    ["/finances", `?review=finance-review:${id}&layout=expanded`],
    ["/finances", "?review=open&review=open"],
    ["/finances/activity", "?cursor=2"],
    ["/finances/reviews/nope", ""],
    [`/finances/reviews/${id}`, "?layout=expanded"],
    ["/finances/chat", ""],
  ] as const)
    expect(expoFinanceAlias(path, query), `${path}${query}`).toBeUndefined();
});

it("keeps custom Spending dates in the address and refuses anything that is not a day", () => {
  const custom = (from: string) =>
    isExpoFinanceRoute("/finances/spending", `?period=custom&from=${from}&through=2026-12-27`);
  expect(custom("2026-12-20")).toBe(true);
  expect(custom("last-week")).toBe(false);
});
