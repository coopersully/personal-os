import { type FinanceMonth, type FinanceMonths, financeMonthsSchema } from "@personal-os/domain";

/** Seven months of made-up money for tests and previews, June to a December that isn't over. */
const months = ["06", "07", "08", "09", "10", "11", "12"].map((month) => `2026-${month}`);
const paychecks = [2, 3, 2, 2, 2, 2, 2];
const interest = [27, 28, 30, 31, 31, 33, 0];
const markets = [-310, 540, -190, 410, 620, 280, 180];
const spent: [string, boolean, number[]][] = [
  ["Rent", true, [2800, 2800, 2800, 2800, 2800, 2800, 2800]],
  ["Bills", true, [602, 631, 646, 618, 609, 614, 295]],
  ["Shopping", false, [690, 742, 3011, 705, 760, 742, 336]],
  ["Groceries", false, [572, 618, 590, 604, 588, 610, 386]],
  ["Home", false, [540, 566, 571, 612, 655, 598, 318]],
  ["Entertainment", false, [455, 640, 380, 472, 510, 495, 248]],
  ["Dining", false, [386, 402, 430, 447, 476, 498, 412]],
  ["Transport", false, [268, 301, 274, 918, 292, 283, 142]],
];
export const categoryId = (name: string) =>
  `00000000-0000-4000-8000-00000000000${spent.findIndex(([known]) => known === name) + 1}`;
const at = (values: readonly number[], index: number) => values[index] as number;
const billsOf = (index: number) =>
  spent.reduce((sum, [, bill, values]) => sum + (bill ? at(values, index) : 0), 0);
const mean = (values: readonly number[]) =>
  Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100);
const over = (values: readonly number[]) => values.slice(0, 6);
const pay = 412_500;

const diningShops = (index: number) => [
  { name: "Corner Coffee", cents: 5_600 + index * 820, count: 8 + index },
  ...(index >= 3 ? [{ name: "Olmsted", cents: 7_400, count: 1 }] : []),
];

const inOf = months.map((_, index) => at(paychecks, index) * pay + at(interest, index) * 100);
const outOf = months.map(
  (_, index) => spent.reduce((sum, [, , values]) => sum + at(values, index), 0) * 100,
);
const none = { categoryId: null, transactionId: null };
const notes: Record<string, FinanceMonth["notes"]> = {
  "2026-07": [
    {
      kind: "paychecks",
      title: "Three paychecks",
      detail: "July 2, 16 and 30. Most months have two.",
      ...none,
    },
  ],
  "2026-08": [
    {
      kind: "one_off",
      title: "Northside Electronics, $2,299",
      detail: "$1,877 kept without it.",
      categoryId: categoryId("Shopping"),
      transactionId: "00000000-0000-4000-8000-000000000099",
    },
  ],
  "2026-12": [
    {
      kind: "pay_coming",
      title: "One more paycheck",
      detail: "$4,125 on December 31",
      ...none,
    },
    {
      kind: "bills_coming",
      title: "$323 of bills left",
      detail: "Electric, Phone and Insurance",
      ...none,
    },
  ],
};

let worth = 3_500_000;
const items = months.map((month, index): FinanceMonth => {
  const inCents = at(inOf, index);
  const outCents = at(outOf, index);
  const marketsCents = at(markets, index) * 100;
  const changeCents = inCents - outCents + marketsCents;
  worth += changeCents;
  const current = index === 6;
  return {
    month,
    from: `${month}-01`,
    through: `${month}-${["06", "09", "11"].includes(month.slice(5)) ? 30 : 31}`,
    state: current ? "current" : "finished",
    totals: {
      inCents,
      outCents,
      keptCents: inCents - outCents,
      billsCents: billsOf(index) * 100,
    },
    pendingCents: 0,
    checked: false,
    categories: spent
      .map(([name, bill, values]) => ({
        id: categoryId(name),
        name,
        categoryIds: [categoryId(name)],
        cents: at(values, index) * 100,
        billCents: bill ? at(values, index) * 100 : 0,
        shops: name === "Dining" ? diningShops(index) : [],
      }))
      .sort((a, b) => b.cents - a.cents),
    sources: [
      { name: "Studio North", kind: "pay", cents: at(paychecks, index) * pay, count: 2 },
      ...(interest[index]
        ? [
            {
              name: "Interest",
              kind: "interest" as const,
              cents: at(interest, index) * 100,
              count: 1,
            },
          ]
        : []),
    ],
    paychecks: Array.from({ length: at(paychecks, index) }, (_, at) => ({
      name: "Studio North",
      date: `${month}-${["02", "16", "30"][at]}`,
      cents: pay,
    })),
    notIncome: { paidBackCents: 9_200, betweenAccountsCents: 115_000, unsortedCents: 0 },
    netWorth: { endCents: worth, changeCents, marketsCents, workedOut: index < 6 },
    expected: current
      ? {
          paychecks: [{ name: "Studio North", date: "2026-12-31", cents: pay }],
          bills: [{ name: "Electric", date: "2026-12-29", cents: 32_300 }],
          inCents: inCents + pay,
          outCents: outCents + 126_300,
          keptCents: inCents + pay - outCents - 126_300,
        }
      : null,
    gap: null,
    notes: notes[month] ?? [],
  };
});

const averageIn = Math.round(mean(over(inOf)) / 100);
const averageOut = Math.round(mean(over(outOf)) / 100);
export const monthsFixture: FinanceMonths = financeMonthsSchema.parse({
  asOf: "2026-12-22",
  timezone: "America/New_York",
  currencyCode: "USD",
  history: { from: "2025-01-03", loading: false },
  months: items,
  average: {
    months: months.slice(0, 6),
    inCents: averageIn,
    outCents: averageOut,
    keptCents: averageIn - averageOut,
    billsCents: Math.round(mean(over(months.map((_, index) => billsOf(index) * 100))) / 100),
    categories: spent
      .map(([name, bill, values]) => ({
        id: categoryId(name),
        name,
        categoryIds: [categoryId(name)],
        cents: mean(over(values)),
        billCents: bill ? mean(over(values)) : 0,
      }))
      .sort((a, b) => b.cents - a.cents),
    sources: [
      { name: "Studio North", kind: "pay", cents: Math.round((13 * pay) / 6), count: 13 },
      { name: "Interest", kind: "interest", cents: mean(over(interest)), count: 6 },
    ],
    notIncome: { paidBackCents: 9_200, betweenAccountsCents: 115_000, unsortedCents: 0 },
    paychecks: { count: 2, cents: 2 * pay },
    netWorth: {
      changeCents: averageIn - averageOut + mean(over(markets)),
      marketsCents: mean(over(markets)),
      months: months.slice(0, 6),
    },
  },
  notes: [
    {
      kind: "paychecks",
      title: "Plan on $8,250",
      detail: "July had three paychecks. Most months have two.",
      ...none,
    },
    {
      kind: "category",
      title: "Dining keeps climbing",
      detail: "$386 in June, $498 in November.",
      categoryId: categoryId("Dining"),
      transactionId: null,
    },
  ],
});
