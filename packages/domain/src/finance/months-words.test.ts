import { describe, expect, it } from "vitest";
import {
  type FinanceMonth,
  type FinanceMonths,
  financeMonthFinished,
  financeMonthMoney,
  financeMonthsSpan,
  financeMonthWords,
  financeUsualMonthWords,
  isUsualMonthAmount,
  isWellAboveUsualMonth,
} from "../index.js";

const month = (name: string, kept: number, more: Partial<FinanceMonth> = {}): FinanceMonth => ({
  month: name,
  from: `${name}-01`,
  through: `${name}-28`,
  state: "finished",
  totals: { inCents: 800_000, outCents: 800_000 - kept, keptCents: kept, billsCents: 0 },
  pendingCents: 0,
  checked: false,
  categories: [],
  sources: [],
  paychecks: [],
  notIncome: { paidBackCents: 0, betweenAccountsCents: 0, unsortedCents: 0 },
  netWorth: null,
  expected: null,
  gap: null,
  notes: [],
  ...more,
});
const view = (
  months: FinanceMonth[],
  kept: number | null,
  more: Partial<FinanceMonths> = {},
): FinanceMonths => {
  const over = months.filter((item) => item.state === "finished").map((item) => item.month);
  return {
    asOf: "2026-12-05",
    timezone: "America/New_York",
    currencyCode: "USD",
    history: { from: "2026-08-14", loading: false },
    months,
    average:
      kept === null
        ? null
        : {
            months: over,
            inCents: 800_000,
            outCents: 800_000 - kept,
            keptCents: kept,
            billsCents: 0,
            categories: [],
            sources: [],
            notIncome: { paidBackCents: 0, betweenAccountsCents: 0, unsortedCents: 0 },
            paychecks: { count: 2, cents: 800_000 },
            netWorth: null,
          },
    notes: [],
    ...more,
  };
};
const october = month("2026-10", 150_000);
const november = month("2026-11", 250_000);

it("writes whole dollars with a sign only when asked", () => {
  expect(financeMonthMoney(-42_249)).toBe("−$422");
  expect(financeMonthMoney(123_456, true)).toBe("+$1,235");
  expect(financeMonthMoney(-20, true)).toBe("$0");
});

it("names the averaged months, and lists them when one in between is left out", () => {
  expect(financeMonthsSpan([])).toBe("");
  expect(financeMonthsSpan(["2026-11"])).toBe("November");
  expect(financeMonthsSpan(["2026-10", "2026-11"])).toBe("October to November");
  expect(financeMonthsSpan(["2026-08", "2026-10", "2026-11"])).toBe("August, October and November");
});

it("calls a small difference usual and only a large one well above", () => {
  expect(isUsualMonthAmount(102_400, 100_000)).toBe(true);
  expect(isUsualMonthAmount(110_000, 100_000)).toBe(false);
  expect(isWellAboveUsualMonth(114_000, 100_000)).toBe(false);
  expect(isWellAboveUsualMonth(126_000, 100_000)).toBe(true);
});

describe("a usual month", () => {
  it.each([
    [
      view([october, november], 193_100),
      "You keep about $1,930 a month",
      "Average of October to November.",
      "okay",
    ],
    [
      view([october, november], -40_000),
      "You spend about $400 a month more than comes in",
      "Average of October to November.",
      "tight",
    ],
    [
      view([november], 250_000),
      "You keep about $2,500 a month",
      "Going by November, your one finished month.",
      "okay",
    ],
    [
      view([month("2026-09", 0, { state: "gap" }), october, november], 200_000),
      "You keep about $2,000 a month",
      "Without September, which has a gap.",
      "okay",
    ],
    [
      view([month("2026-09", 0, { state: "unreadable", totals: null }), november], 200_000),
      "You keep about $2,000 a month",
      "Without September, which doesn’t add up yet.",
      "okay",
    ],
    [
      view([], null, { history: { from: "2026-12-01", loading: true } }),
      "Getting your past months",
      "December is here. The rest are on their way.",
      "okay",
    ],
    [
      view([], null),
      "Your usual month isn’t ready",
      "It shows up here once a whole month has finished.",
      "okay",
    ],
    [
      view([], null, { history: { from: null, loading: false } }),
      "No months yet",
      "Connect a bank and your past months show up here.",
      "fog",
    ],
  ])("says it in one sentence (case %#)", (given, title, detail, tone) => {
    expect(financeUsualMonthWords(given)).toEqual({ title, detail, tone });
  });
});

describe("one month", () => {
  const all = view([october, november], 200_000);
  const words = (item: FinanceMonth, given = all) => {
    const { title, detail } = financeMonthWords(given, item);
    return `${title} | ${detail}`;
  };
  const oneOff = {
    kind: "one_off" as const,
    title: "Northside Electronics, $2,299",
    detail: "$1,877 kept without it.",
    categoryId: null,
    transactionId: null,
  };
  const expected = (kept: number) => ({
    paychecks: [],
    bills: [],
    inCents: 0,
    outCents: 0,
    keptCents: kept,
  });
  it.each<[FinanceMonth, string]>([
    [november, "You kept $2,500 in November | $500 more than your average."],
    [october, "You kept $1,500 in October | $500 less than your average."],
    [month("2026-11", 200_050), "You kept $2,001 in November | The same as your average."],
    [month("2026-08", -42_200), "You spent $422 more than came in | August."],
    [
      month("2026-08", -42_200, { notes: [oneOff] }),
      "You spent $422 more than came in | August had one large purchase: Northside Electronics, $2,299.",
    ],
    [
      month("2026-11", -42_200, { state: "settling" }),
      "You spent $422 more than came in | November. Late charges may still land.",
    ],
    [
      month("2026-08", 90_000, { state: "partial" }),
      "You kept $900 in August | Your history starts August 14, so it stays out of your average.",
    ],
    [
      month("2026-09", 90_000, {
        state: "gap",
        gap: {
          accountId: "a",
          accountName: "Travel card",
          from: "2026-09-08",
          through: "2026-09-19",
        },
      }),
      "September has a gap | Travel card is missing September 8 to 19, so it stays out of your average.",
    ],
    [
      month("2026-09", 90_000, {
        state: "gap",
        gap: {
          accountId: "a",
          accountName: "Travel card",
          from: "2026-09-08",
          through: "2026-09-08",
        },
      }),
      "September has a gap | Travel card is missing September 8, so it stays out of your average.",
    ],
    [
      month("2026-09", 90_000, {
        state: "gap",
        gap: {
          accountId: "a",
          accountName: "Travel card",
          from: "2026-09-28",
          through: "2026-10-02",
        },
      }),
      "September has a gap | Travel card is missing September 28 to October 2, so it stays out of your average.",
    ],
    [
      month("2026-09", 90_000, { state: "gap" }),
      "September has a gap | A bank left some days out.",
    ],
    [
      month("2026-09", 0, { state: "unreadable", totals: null }),
      "September doesn’t add up yet | Some of its transactions need a look first. It stays out of your average.",
    ],
    [
      month("2026-12", 331_300, { state: "current", expected: expected(617_500) }),
      "On track to keep $6,180 | December isn’t finished. $3,313 kept so far.",
    ],
    [
      month("2026-12", -20_000, { state: "current", expected: expected(-51_000) }),
      "On track to spend $510 more than comes in | December isn’t finished. $200 over so far.",
    ],
    [
      month("2026-12", 331_300, { state: "current" }),
      "You’ve kept $3,313 so far | December isn’t finished.",
    ],
    [
      month("2026-12", -20_000, { state: "current" }),
      "$200 more out than in so far | December isn’t finished.",
    ],
  ])("says what happened (case %#)", (item, sentence) => {
    expect(words(item)).toBe(sentence);
  });
  it("compares with nothing until there is a second month", () => {
    expect(words(november, view([november], 250_000))).toBe(
      "You kept $2,500 in November | What came in, less what went out.",
    );
  });
});

describe("a month that just finished", () => {
  const worth = { endCents: 0, changeCents: 192_300, marketsCents: 0, workedOut: false };
  const on = (asOf: string, item: FinanceMonth, kept = 200_000) =>
    financeMonthFinished(view([october, item], kept, { asOf }));
  it("is news from the 4th to the 10th, and only once its charges are in", () => {
    expect(on("2026-12-03", november)).toBeNull();
    expect(on("2026-12-04", november)?.month).toBe("2026-11");
    expect(on("2026-12-10", november)?.month).toBe("2026-11");
    expect(on("2026-12-11", november)).toBeNull();
    expect(on("2026-12-05", month("2026-11", 0, { state: "gap" }))).toBeNull();
    expect(financeMonthFinished(view([october], 200_000))).toBeNull();
  });
  it("says what was kept against the average, and how net worth moved", () => {
    expect(on("2026-12-05", { ...november, netWorth: worth })).toEqual({
      month: "2026-11",
      title: "You kept $2,500 in November, $500 over your average.",
      line: "Net worth is up $1,923.",
    });
    expect(on("2026-12-05", month("2026-11", 150_000))?.title).toBe(
      "You kept $1,500 in November, $500 under your average.",
    );
    expect(on("2026-12-05", month("2026-11", 200_000))).toMatchObject({
      title: "You kept $2,000 in November.",
      line: "$8,000 came in and $6,000 went out.",
    });
    const over = month("2026-11", -42_200, {
      netWorth: { ...worth, changeCents: -61_200 },
      notes: [
        {
          kind: "category",
          title: "Dining, $800",
          detail: "",
          categoryId: null,
          transactionId: null,
        },
      ],
    });
    expect(on("2026-12-05", over)).toMatchObject({
      title: "You spent $422 more than came in during November.",
      line: "Net worth is down $612. Dining, $800.",
    });
  });
});
