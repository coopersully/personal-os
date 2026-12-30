import { expect, it } from "vitest";
import { defaultLedger, ledgerHref, readLedger } from "./ledger-url";

const a = "10000000-0000-4000-8000-000000000001";
const b = "20000000-0000-4000-8000-000000000002";

it("reads the bare ledger as the default view", () => {
  expect(readLedger("")).toEqual(defaultLedger);
  expect(ledgerHref(defaultLedger)).toBe("/finances/transactions");
});

it("reads every filter the web ledger writes, in the API's own terms", () => {
  const ledger = readLedger(
    `?search=coffee&accountId=${a}&accountId=${b}&categoryIds=${a}&uncategorized=true&flow=out` +
      "&minAmount=5&maxAmount=20.50&hasNotes=true&from=2026-11-01&to=2026-11-30&pending=pending" +
      `&reviewState=needs_review&sortBy=merchant&transactionId=${b}`,
  );
  expect(ledger).toEqual({
    view: {
      accountIds: [a, b],
      categoryIds: [a],
      uncategorized: true,
      flow: "out",
      minAmount: 5,
      maxAmount: 20.5,
      notes: "with",
      review: "needs_review",
      sortBy: "merchant",
      // A sort without a direction takes the field's natural order.
      sortDirection: "asc",
    },
    search: "coffee",
    pending: "pending",
    from: "2026-11-01",
    to: "2026-11-30",
    transactionId: b,
  });
});

it("merges single and list account keys and reads the older review spelling", () => {
  expect(readLedger(`?accountIds=${a},${b}&accountId=${a}`)?.view.accountIds).toEqual([a, b]);
  expect(readLedger("?review=resolved")?.view.review).toBe("resolved");
  expect(readLedger("?hasNotes=false")?.view.notes).toBe("without");
  expect(readLedger("?pending=posted")?.pending).toBe("posted");
  expect(readLedger("?view=table")).toEqual(defaultLedger);
});

it.each([
  "?import=1",
  "?checks=1",
  "?financeTask=correct",
  "?layout=expanded",
  `?merchantIds=${a}`,
  "?view=cards",
  "?group=account",
  "?spending=%7B%7D",
  "?item=x",
  "?transactionId=nope",
  `?transactionId=${a}&transactionId=${a}`,
  "?accountId=nope",
  "?accountIds=nope",
  "?search=",
  `?search=${"x".repeat(161)}`,
  "?search=a&search=b",
  "?flow=sideways",
  "?minAmount=abc",
  "?minAmount=1.234",
  "?minAmount=20&maxAmount=5",
  "?from=2026-13-01",
  "?from=2026-12-01&to=2026-11-01",
  "?pending=true",
  "?reviewState=open",
  "?review=resolved&reviewState=resolved",
  "?sortBy=category",
  "?sortDirection=up",
  "?uncategorized=yes",
])("leaves %s to the compatibility renderer", (search) => {
  expect(readLedger(search)).toBeNull();
});

it("refuses more account choices than the API filters at once", () => {
  const many = Array.from(
    { length: 51 },
    (_, index) => `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  );
  expect(readLedger(`?accountIds=${many.slice(0, 50).join(",")}`)).not.toBeNull();
  expect(readLedger(`?accountIds=${many.join(",")}`)).toBeNull();
});

it("writes only what differs from the default, and reads back what it wrote", () => {
  const ledger = {
    ...defaultLedger,
    view: {
      ...defaultLedger.view,
      accountIds: [a, b],
      categoryIds: [b],
      uncategorized: true,
      flow: "transfer" as const,
      minAmount: 1.5,
      notes: "without" as const,
      review: "resolved" as const,
      sortBy: "amount" as const,
      sortDirection: "asc" as const,
    },
    search: " rent ",
    pending: "posted" as const,
    from: "2026-11-01",
    transactionId: a,
  };
  const href = ledgerHref(ledger);
  expect(href).toBe(
    `/finances/transactions?search=rent&accountIds=${a}%2C${b}&categoryIds=${b}&uncategorized=true` +
      "&flow=transfer&minAmount=1.5&hasNotes=false&from=2026-11-01&pending=posted" +
      `&reviewState=resolved&sortBy=amount&sortDirection=asc&transactionId=${a}`,
  );
  expect(readLedger(href.slice(href.indexOf("?")))).toEqual({ ...ledger, search: "rent" });
});

it("preserves the selected currency through a shared URL and removes cleared filters", async () => {
  const { ledgerParams } = await import("./ledger-url");
  for (const amountCurrency of ["USD", "EUR"]) {
    const view = { ...defaultLedger.view, minAmount: 50, maxAmount: 50, amountCurrency };
    const state = { ...defaultLedger, view };
    expect(readLedger(ledgerHref(state).split("?")[1] as string)).toEqual(state);
    expect(ledgerParams(state)).toMatchObject({ minAmount: "50", maxAmount: "50", amountCurrency });
  }
  expect(readLedger("?amountCurrency=usd&maxAmount=2")).toBeNull();
  expect(readLedger("?amountCurrency=USD")).toBeNull();
  expect(ledgerParams(defaultLedger)).toMatchObject({
    minAmount: undefined,
    maxAmount: undefined,
    amountCurrency: undefined,
    accountId: undefined,
    accountIds: undefined,
    search: undefined,
  });
});
