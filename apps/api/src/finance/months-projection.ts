import {
  type FinanceMonth,
  type FinanceMonthNote,
  type FinanceMonthsAverage,
  financeBillMerchantKey,
  financeCategoryLabel,
  financeMonthMoney,
  financeMonthName,
  isBankInterestDeposit,
  isFinanceProviderCategoryCode,
  isWellAboveUsualMonth,
  shopName,
  shopNames,
} from "@personal-os/domain";
import { isPayrollDeposit } from "./merchant-identity.js";
import { inRecognitionPeriod, resolveFinanceSpendingEvidence } from "./recognition.js";
import { projectFinanceSpending } from "./spending-contributions.js";
import type { loadFinanceSpendingEvidence } from "./spending-evidence.js";
import { localPostingDates } from "./spending-local-date.js";

type Evidence = Awaited<ReturnType<typeof loadFinanceSpendingEvidence>>;
type PayStream = {
  payer: string;
  accountId: string | null;
  displayName: string;
  status: string;
};
export type MonthFacts = {
  categories: readonly { id: string; name: string }[];
  /** Bills and subscriptions the person confirmed. Savings they set aside are not bills. */
  bills: readonly { merchant: string; merchantId: string | null }[];
  streams: readonly PayStream[];
};
type Charge = {
  transactionId: string;
  name: string;
  cents: number;
  categoryId: string;
  /** Expected, so it shows what is usual but never explains a month. */
  bill?: boolean;
};
export type ProjectedMonth = Pick<
  FinanceMonth,
  "categories" | "notIncome" | "paychecks" | "pendingCents" | "sources"
> & {
  totals: NonNullable<FinanceMonth["totals"]>;
  /** Purchases and bills, the largest first. */
  charges: Charge[];
};

export const unsortedCategory = "uncategorized";
const unsortedName = "Not sorted yet";

/**
 * One row per category as the person reads it. A bank's raw code ("FOOD_AND_DRINK") joins the
 * person's own category of the same name, so a category is never listed twice.
 */
export function monthCategoryRows(categories: MonthFacts["categories"]) {
  const rows = new Map<string, { id: string; name: string; own: boolean }>();
  const keyOf = (label: string) =>
    label
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  for (const { id, name } of categories) {
    const label = financeCategoryLabel(name);
    const key = keyOf(label);
    const own = !isFinanceProviderCategoryCode(name);
    const row = rows.get(key);
    if (!row || (own && !row.own)) rows.set(key, { id, name: label, own });
  }
  const labels = new Map(categories.map(({ id, name }) => [id, financeCategoryLabel(name)]));
  return (categoryId: string | null, written: string | null) => {
    const label = categoryId
      ? (labels.get(categoryId) ?? "Archived category")
      : written && financeCategoryLabel(written);
    if (!label || keyOf(label) === unsortedCategory)
      return { id: unsortedCategory, name: unsortedName };
    const key = keyOf(label);
    const row = rows.get(key);
    return row ? { id: row.id, name: row.name } : { id: key, name: label };
  };
}

const wages = /^INCOME_(?:WAGES|SALARY|MILITARY|GIG_ECONOMY)$/;
const incomeCategory =
  /^(?:income|pay|paychecks?|payroll|salary|wages|interest|dividends?|bonus(?:es)?)$/i;

/** What the person, an agent or the bank says a deposit is. Money that only moved is never pay. */
function incomeKind(
  row: Evidence["transactions"][number],
  streams: readonly PayStream[],
): { kind: "pay" | "interest" | "other"; name: string } | null {
  const detail = row.providerCategoryDetailed ?? "";
  const interest = isBankInterestDeposit(row.merchant) || detail === "INCOME_INTEREST_EARNED";
  // Interest arrives on a schedule too, and it is never a paycheck.
  const stream = streams.find(
    (item) =>
      !interest &&
      item.status === "active" &&
      (!item.accountId || item.accountId === row.accountId) &&
      isPayrollDeposit(item, row.merchant),
  );
  if (stream) return { kind: "pay", name: stream.displayName };
  const decided =
    row.categorySource === "user" ||
    row.categorySource === "agent" ||
    row.categorySource === "rule";
  const says = financeCategoryLabel(row.category);
  const income =
    decided && row.category
      ? incomeCategory.test(says)
      : row.providerCategory
        ? row.providerCategory === "INCOME"
        : !row.category || incomeCategory.test(says);
  if (!income) return null;
  const name = shopName(row.merchant);
  if (interest) return { kind: "interest", name: "Interest" };
  return { kind: wages.test(detail) || /^pay|wages|salary/i.test(says) ? "pay" : "other", name };
}

const share = (cents: number, bps: number | null) => Math.round((cents * (bps ?? 0)) / 10_000);

/** One month's money, by the same rules as Spending. Everything it needs is in the evidence. */
export function projectFinanceMonth(
  evidence: Evidence,
  scope: Parameters<typeof projectFinanceSpending>[1],
  facts: MonthFacts,
): ProjectedMonth {
  const spending = projectFinanceSpending(evidence, scope);
  const rowById = new Map(evidence.transactions.map((row) => [row.id, row]));
  const categoryOf = monthCategoryRows(facts.categories);
  const billKeys = new Set(facts.bills.map((bill) => financeBillMerchantKey(bill.merchant)));
  const billIds = new Set(facts.bills.flatMap((bill) => bill.merchantId ?? []));
  const shops = shopNames(
    spending.contributions.map((row) => rowById.get(row.transactionId)?.merchant ?? ""),
  );
  const categories = new Map<
    string,
    FinanceMonth["categories"][number] & { places: Map<string, { cents: number; count: number }> }
  >();
  const charges = new Map<string, Charge>();
  let billsCents = 0;
  let pendingCents = 0;
  for (const part of spending.contributions) {
    const row = rowById.get(part.transactionId);
    if (!row) continue;
    const { id, name } = categoryOf(part.categoryId, part.allocationId ? null : row.category);
    const category = categories.get(id) ?? {
      id,
      name,
      categoryIds: [] as (string | null)[],
      cents: 0,
      billCents: 0,
      shops: [],
      places: new Map(),
    };
    categories.set(id, category);
    category.cents += part.netCents;
    if (!category.categoryIds.includes(part.categoryId)) category.categoryIds.push(part.categoryId);
    if (part.pending) pendingCents += part.netCents;
    const shop = shops.get(row.merchant) ?? row.merchant;
    const place = category.places.get(shop) ?? { cents: 0, count: 0 };
    place.cents += part.netCents;
    if (part.netCents > 0) place.count += 1;
    category.places.set(shop, place);
    const bill =
      (row.merchantId !== null && billIds.has(row.merchantId)) ||
      billKeys.has(financeBillMerchantKey(row.merchant));
    if (bill) {
      category.billCents += part.netCents;
      billsCents += part.netCents;
    }
    if (part.netCents > 0) {
      // Each part of a split is its own purchase: a deposit paid with the rent is not rent.
      const key = `${row.id}:${id}`;
      const charge = charges.get(key) ?? {
        transactionId: row.id,
        name: shop,
        cents: 0,
        categoryId: id,
        ...(bill && { bill }),
      };
      charge.cents += part.netCents;
      charges.set(key, charge);
    }
  }

  const transactions = localPostingDates(evidence.transactions, scope.timezone);
  const { evidence: resolved } = resolveFinanceSpendingEvidence({ ...evidence, transactions });
  const accountById = new Map(evidence.accounts.map((account) => [account.id, account]));
  const sources = new Map<string, FinanceMonth["sources"][number]>();
  const paychecks: FinanceMonth["paychecks"] = [];
  const notIncome = { paidBackCents: 0, betweenAccountsCents: 0, unsortedCents: 0 };
  let inCents = 0;
  for (const row of transactions) {
    const account = accountById.get(row.accountId);
    if (
      row.pending ||
      (row.providerDirection ?? row.direction) === "expense" ||
      !account?.includeInPlanning ||
      account.ownershipType === "unknown" ||
      account.ownershipShareBps === null ||
      (row.currencyCode ?? account.currencyCode) !== "USD" ||
      !inRecognitionPeriod(row, { from: scope.from, through: scope.through })
    )
      continue;
    // A card's credits are its payments, listed where they left, and refunds.
    const cash = account.kind === "cash" || account.kind === "investment";
    const cents = share(row.amount, account.ownershipShareBps);
    if (resolved.excludedTransactionIds.has(row.id)) continue;
    const refunded = resolved.refundTransactionIds.has(row.id);
    if (
      resolved.transferTransactionIds.has(row.id) ||
      (row.direction === "transfer" && !refunded)
    ) {
      if (cash && row.providerDirection !== null) notIncome.betweenAccountsCents += cents;
      continue;
    }
    if (refunded) {
      notIncome.paidBackCents += cents;
      continue;
    }
    const matched = Math.min(
      cents,
      share(resolved.matchedByCredit.get(row.id) ?? 0, account.ownershipShareBps) +
        (resolved.relationshipReimbursementByCredit.get(row.id) ?? 0),
    );
    notIncome.paidBackCents += matched;
    const rest = cents - matched;
    if (!rest) continue;
    const income = cash ? incomeKind(row, facts.streams) : null;
    if (!income) {
      notIncome.unsortedCents += rest;
      continue;
    }
    inCents += rest;
    if (income.kind === "pay")
      paychecks.push({ name: income.name, date: row.transactionDate, cents: rest });
    const key = `${income.kind}:${income.name.toLowerCase()}`;
    const source = sources.get(key) ?? { ...income, cents: 0, count: 0 };
    source.cents += rest;
    source.count += 1;
    sources.set(key, source);
  }
  const byCents = (a: { cents: number }, b: { cents: number }) => b.cents - a.cents;
  return {
    totals: {
      inCents,
      outCents: spending.netCents,
      keptCents: inCents - spending.netCents,
      billsCents,
    },
    pendingCents,
    categories: [...categories.values()]
      .map(({ places, ...category }) => ({
        ...category,
        shops: [...places].map(([name, place]) => ({ name, ...place })).sort(byCents),
      }))
      .sort(byCents),
    sources: [...sources.values()].sort(byCents),
    paychecks: paychecks.sort((a, b) => a.date.localeCompare(b.date)),
    notIncome,
    charges: [...charges.values()].sort(byCents),
  };
}

type Finished = { month: FinanceMonth; projected: ProjectedMonth };
const mean = (values: readonly number[]) =>
  Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

/** The number of paychecks most months have. Between two, the smaller, so a plan is never short. */
function usualPaychecks(months: readonly Finished[]) {
  const counts = new Map<number, number>();
  for (const { projected } of months) {
    const count = projected.paychecks.length;
    counts.set(count, (counts.get(count) ?? 0) + 1);
  }
  const [count = 0] = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [];
  const typical = months
    .filter(({ projected }) => projected.paychecks.length === count)
    .map(({ projected }) => projected.paychecks.reduce((sum, pay) => sum + pay.cents, 0));
  return { count, cents: typical.length ? mean(typical) : 0 };
}

/** A usual month, from finished months only. In less Out is Kept to the cent, as in every month. */
export function averageFinanceMonths(months: readonly Finished[]): FinanceMonthsAverage | null {
  if (!months.length) return null;
  const of = (read: (item: Finished) => number) => mean(months.map(read));
  const categories = new Map<string, FinanceMonthsAverage["categories"][number]>();
  const sources = new Map<string, FinanceMonthsAverage["sources"][number]>();
  for (const { projected } of months) {
    for (const { shops: _, ...row } of projected.categories) {
      const total = categories.get(row.id) ?? { ...row, categoryIds: [], cents: 0, billCents: 0 };
      total.cents += row.cents;
      total.billCents += row.billCents;
      total.categoryIds = [...new Set([...total.categoryIds, ...row.categoryIds])];
      categories.set(row.id, total);
    }
    for (const row of projected.sources) {
      const key = `${row.kind}:${row.name.toLowerCase()}`;
      const total = sources.get(key) ?? { ...row, cents: 0, count: 0 };
      total.cents += row.cents;
      total.count += row.count;
      sources.set(key, total);
    }
  }
  const each = (cents: number) => Math.round(cents / months.length);
  const inCents = of(({ projected }) => projected.totals.inCents);
  const outCents = of(({ projected }) => projected.totals.outCents);
  const worth = months.filter(({ month }) => month.netWorth);
  return {
    months: months.map(({ month }) => month.month),
    inCents,
    outCents,
    keptCents: inCents - outCents,
    billsCents: of(({ projected }) => projected.totals.billsCents),
    categories: [...categories.values()]
      .map((row) => ({ ...row, cents: each(row.cents), billCents: each(row.billCents) }))
      .sort((a, b) => b.cents - a.cents),
    sources: [...sources.values()]
      .map((row) => ({ ...row, cents: each(row.cents) }))
      .sort((a, b) => b.cents - a.cents),
    notIncome: {
      paidBackCents: of(({ projected }) => projected.notIncome.paidBackCents),
      betweenAccountsCents: of(({ projected }) => projected.notIncome.betweenAccountsCents),
      unsortedCents: of(({ projected }) => projected.notIncome.unsortedCents),
    },
    paychecks: usualPaychecks(months),
    netWorth: worth.length
      ? {
          changeCents: mean(worth.map(({ month }) => month.netWorth?.changeCents ?? 0)),
          marketsCents: mean(worth.map(({ month }) => month.netWorth?.marketsCents ?? 0)),
          months: worth.map(({ month }) => month.month),
        }
      : null,
  };
}

const words = ["No", "One", "Two", "Three", "Four", "Five", "Six"];
const paychecksWords = (count: number) =>
  `${words[count] ?? count} paycheck${count === 1 ? "" : "s"}`;
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const note = (
  kind: FinanceMonthNote["kind"],
  title: string,
  detail: string,
  about: Partial<Pick<FinanceMonthNote, "categoryId" | "transactionId">> = {},
): FinanceMonthNote => ({ kind, title, detail, categoryId: null, transactionId: null, ...about });
const daysOf = (dates: readonly string[], month: string) => {
  const days = dates.map((date) => Number(date.slice(8)));
  const last = days.pop();
  return `${financeMonthName(month)} ${days.length ? `${days.join(", ")} and ` : ""}${last}`;
};

/** A single purchase has to be this large, and this much of a usual month, to explain one. */
const oneOffCents = 30_000;
const oneOffShare = 0.08;
/** What made a month different, at most two reasons. Says nothing about an ordinary month. */
export function monthNotes(
  item: Finished,
  average: FinanceMonthsAverage | null,
  others: readonly Finished[],
): FinanceMonthNote[] {
  if (!average || !others.length) return [];
  const { projected, month } = item;
  const notes: FinanceMonthNote[] = [];
  const paid = projected.paychecks.length;
  const usual = average.paychecks.count;
  if (usual > 0 && paid !== usual)
    notes.push(
      note(
        "paychecks",
        paychecksWords(paid),
        paid
          ? `${daysOf(
              projected.paychecks.map((pay) => pay.date),
              month.month,
            )}. Most months have ${lower(words[usual] ?? String(usual))}.`
          : `Most months have ${lower(words[usual] ?? String(usual))}.`,
      ),
    );
  // A purchase this size most months, at one place or in one category, is a habit: rent stays rent
  // when the landlord changes, and when only the later landlord is listed as a bill.
  const oneOff = projected.charges.find(
    (charge) =>
      !charge.bill &&
      charge.cents >= Math.max(oneOffCents, average.outCents * oneOffShare) &&
      others.filter(({ projected: other }) =>
        other.charges.some(
          (past) =>
            (past.name === charge.name || past.categoryId === charge.categoryId) &&
            past.cents * 2 >= charge.cents,
        ),
      ).length *
        2 <
        others.length,
  );
  if (oneOff) {
    const kept = projected.totals.keptCents + oneOff.cents;
    notes.push(
      note(
        "one_off",
        `${oneOff.name}, ${financeMonthMoney(oneOff.cents)}`,
        projected.totals.keptCents < 0 && kept >= 0
          ? `${financeMonthMoney(kept)} kept without it.`
          : "One large purchase, not a usual one.",
        { categoryId: oneOff.categoryId, transactionId: oneOff.transactionId },
      ),
    );
  }
  const usualOf = new Map(average.categories.map((row) => [row.id, row.cents]));
  const over = projected.categories
    .map((row) => ({ row, more: row.cents - (usualOf.get(row.id) ?? 0) }))
    .filter(
      ({ row }) =>
        row.id !== oneOff?.categoryId && isWellAboveUsualMonth(row.cents, usualOf.get(row.id) ?? 0),
    )
    .sort((a, b) => b.more - a.more)[0];
  if (over)
    notes.push(
      note(
        "category",
        `${over.row.name}, ${financeMonthMoney(over.row.cents)}`,
        `${financeMonthMoney(over.more)} more than usual.`,
        { categoryId: over.row.id },
      ),
    );
  const worth = month.netWorth;
  if (
    worth &&
    Math.abs(worth.marketsCents) >= 20_000 &&
    Math.abs(worth.marketsCents) > Math.abs(projected.totals.keptCents)
  )
    notes.push(
      note(
        "markets",
        `Markets had a ${worth.marketsCents > 0 ? "good" : "hard"} month`,
        `${financeMonthMoney(Math.abs(worth.marketsCents))} of the change wasn’t from saving.`,
      ),
    );
  return notes.slice(0, 2);
}

/** What a run of months shows that one can't: an extra payday, or a category that keeps rising. */
export function averageNotes(
  months: readonly Finished[],
  average: FinanceMonthsAverage | null,
): FinanceMonthNote[] {
  if (!average || months.length < 3) return [];
  const notes: FinanceMonthNote[] = [];
  const { count, cents } = average.paychecks;
  const extra = months.filter(({ projected }) => projected.paychecks.length > count);
  if (count && extra.length)
    notes.push(
      note(
        "paychecks",
        `Plan on ${financeMonthMoney(cents)}`,
        `${extra.map(({ month }) => financeMonthName(month.month)).join(" and ")} had ${lower(paychecksWords(Math.max(...extra.map(({ projected }) => projected.paychecks.length))))}. Most months have ${lower(words[count] ?? String(count))}.`,
      ),
    );
  const centsOf = ({ projected }: Finished, id: string) =>
    projected.categories.find((row) => row.id === id)?.cents ?? 0;
  const climbing = average.categories
    .filter((row) => row.id !== unsortedCategory)
    .map((row) => {
      const values = months.map((item) => centsOf(item, row.id));
      let start = values.length - 1;
      while (start > 0 && (values[start - 1] ?? 0) < (values[start] ?? 0)) start--;
      return { row, start, from: values[start] ?? 0, to: values.at(-1) ?? 0 };
    })
    .filter(
      ({ start, from, to }) =>
        months.length - start >= 3 && from > 0 && to - from >= Math.max(7500, from * 0.25),
    )
    .sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  if (climbing)
    notes.push(
      note(
        "category",
        `${climbing.row.name} keeps climbing`,
        `${financeMonthMoney(climbing.from)} in ${financeMonthName(months[climbing.start]?.month.month ?? "")}, ${financeMonthMoney(climbing.to)} in ${financeMonthName(months.at(-1)?.month.month ?? "")}.`,
        { categoryId: climbing.row.id },
      ),
    );
  return notes;
}

/** What is still to come this month, as notes. */
export function comingNotes(
  expected: NonNullable<FinanceMonth["expected"]>,
  today = "",
): FinanceMonthNote[] {
  const { paychecks, bills } = expected;
  const total = (rows: readonly { cents: number }[]) =>
    rows.reduce((sum, row) => sum + row.cents, 0);
  // Bills come earliest first, so a name keeps the date it has been waiting on.
  const due = new Map(bills.toReversed().map((bill) => [bill.name, bill.date]));
  const names = [...new Set(bills.map((bill) => bill.name))].map((name) => {
    const date = due.get(name) ?? today;
    return date < today ? `${name} (due ${daysOf([date], date.slice(0, 7))})` : name;
  });
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  const lastDay = paychecks[0]?.date;
  return [
    ...(lastDay
      ? [
          note(
            "pay_coming",
            paychecks.length === 1
              ? "One more paycheck"
              : `${paychecksWords(paychecks.length)} to come`,
            `${financeMonthMoney(total(paychecks))} ${paychecks.length > 1 ? "from" : lastDay < today ? "was due on" : "on"} ${daysOf([lastDay], lastDay.slice(0, 7))}`,
          ),
        ]
      : []),
    ...(bills.length
      ? [
          note(
            "bills_coming",
            `${financeMonthMoney(total(bills))} of bills left`,
            shown.length > 1
              ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`
              : `${shown[0]}`,
          ),
        ]
      : []),
  ];
}
