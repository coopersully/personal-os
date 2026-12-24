import type { financeTransactions } from "@personal-os/database";
import { type CashflowCadence, cadenceFromDates } from "../finance-cashflow.js";
import { isCreditCardPaymentMovement } from "./card-payment.js";

/**
 * What nohmi calls a bill: the same company charging the person on a schedule, for about the same
 * amount, and still doing it. Rent, a phone plan, insurance and a streaming subscription are bills.
 * Going back to the same pizza place is a habit, and moving money or paying off a card is neither.
 */
type Charge = Pick<
  typeof financeTransactions.$inferSelect,
  | "accountId"
  | "amount"
  | "category"
  | "categorySource"
  | "id"
  | "merchant"
  | "providerCategory"
  | "providerCategoryDetailed"
  | "reconciliationStatus"
  | "transactionDate"
  | "transferGroupId"
>;

/**
 * - `move`: money moved or a card paid off. Never a bill.
 * - `obligation`: rent, utilities, insurance, loans, subscriptions. Its amount may vary.
 * - `everyday`: groceries, dining, rides, pharmacy. Only an identical
 *   monthly charge is a bill, and one sorted as food never is.
 * - `other`: anything else. A bill only when its amount holds steady.
 */
export type ChargeKind = "move" | "obligation" | "everyday" | "other";

const everydayProviders = new Set([
  "FOOD_AND_DRINK",
  "GENERAL_MERCHANDISE",
  "ENTERTAINMENT",
  "PERSONAL_CARE",
  "TRAVEL",
  "TRANSPORTATION",
  "MEDICAL",
  "HOME_IMPROVEMENT",
  "BANK_FEES",
]);
const everydayNames =
  /^(groceries|dining|restaurants?|food( and drink)?|coffee( shops?)?|shopping|entertainment|personal care|travel|auto & transport|transport(ation)?|gas|health|medical|therapy|gifts?|home improvement)$/i;
/**
 * Food is never a bill, however regular the order. Only a sorted category says so: banks also label
 * a grocery delivery membership as food, and that is a subscription.
 */
const foodNames = /^(groceries|dining|restaurants?|food( and drink)?|coffee( shops?)?)$/i;
const obligationNames =
  /^(bills?( (&|and) utilities)?|utilities|housing|rent|mortgage|insurance|subscriptions?|phone|internet|loans?|childcare)$/i;
const moveNames = /^(transfers?|investments?|savings|credit card payments?)$/i;
const membershipDetails =
  /^(PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS|ENTERTAINMENT_MUSIC_AND_AUDIO|ENTERTAINMENT_TV_AND_MOVIES)$/;
const obligationDetails =
  /^(RENT_AND_UTILITIES_|GENERAL_SERVICES_(INSURANCE|STORAGE|CHILDCARE)|LOAN_PAYMENTS_(CAR|MORTGAGE|PERSONAL_LOAN|STUDENT_LOAN))/;
const obligationMerchants =
  /\b(rent|mortgage|insurance|utilit(y|ies)|electric|water|internet|loan)\b/i;
const personToPerson = /^(venmo|zelle|cash app|eft|ach)\b/i;
const subscriptionMerchants =
  /netflix|spotify|adobe|apple\.com\/bill|icloud|youtube|hulu|disney|amazon prime|dropbox|notion|chatgpt|github/i;

export function isSubscriptionCharge(row: Pick<Charge, "category" | "merchant">) {
  return (
    row.category?.trim().toLowerCase() === "subscriptions" ||
    subscriptionMerchants.test(row.merchant)
  );
}

export function chargeKind(row: Charge): ChargeKind {
  if (
    row.transferGroupId ||
    row.reconciliationStatus === "matched" ||
    isCreditCardPaymentMovement(row, true)
  )
    return "move";
  const category = row.category?.trim() ?? "";
  if (moveNames.test(category)) return "move";
  if (isSubscriptionCharge(row) || obligationNames.test(category)) return "obligation";
  // What the person, their agent or a rule decided says more than the bank's own label.
  if (everydayNames.test(category)) return "everyday";
  const detail = row.providerCategoryDetailed ?? "";
  const provider = row.providerCategory ?? "";
  if (membershipDetails.test(detail)) return "other";
  if (obligationDetails.test(detail) || provider === "RENT_AND_UTILITIES") return "obligation";
  if (provider.startsWith("TRANSFER_") || personToPerson.test(row.merchant)) return "move";
  if (everydayProviders.has(provider)) return "everyday";
  return obligationMerchants.test(row.merchant) ? "obligation" : "other";
}

export interface DetectedBill<T extends Charge> {
  /** The charges that make up this bill, oldest first. The merchant's other charges are left out. */
  rows: T[];
  cadence: {
    average: number;
    cadence: Exclude<CashflowCadence, "irregular">;
    regular: boolean;
  };
  kind: "bill" | "subscription";
}

const cycleDays = { weekly: 7, biweekly: 14, monthly: 31, quarterly: 92, yearly: 366 } as const;
/** How late the next charge may be before nohmi takes the bill to have stopped. */
const graceDays = { weekly: 4, biweekly: 5, monthly: 10, quarterly: 15, yearly: 14 } as const;
const day = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const datesOf = (rows: readonly Charge[]) =>
  [...new Set(rows.map((row) => row.transactionDate))].toSorted();

export function billTolerance(amount: number) {
  return Math.max(300, Math.round(amount * 0.08));
}

/** What the next charge should cost: the newest price once it has repeated, else the average. */
export function expectedBillAmount(rows: readonly Pick<Charge, "amount">[]) {
  const latest = rows.at(-1)?.amount ?? 0;
  const changed = rows.findLastIndex(
    (row) => Math.abs(row.amount - latest) > billTolerance(latest),
  );
  const current = rows.slice(changed + 1);
  const basis = current.length > 1 ? current : rows;
  return Math.round(basis.reduce((total, row) => total + row.amount, 0) / (basis.length || 1));
}

/** Within a few days of the same day of the month, counting the 30th and the 2nd as close. */
function sameDayOfMonth(dates: readonly string[]) {
  const days = dates.map((date) => Number(date.slice(8, 10)));
  const anchor = days.at(-1) ?? 1;
  return days.every((value) => {
    const gap = Math.abs(value - anchor);
    return Math.min(gap, 31 - gap) <= 3;
  });
}

/**
 * The bill in one merchant's charges on one account, or null when they aren't one. `rows` are
 * oldest first and `asOf` is the last day the account's charges are known through.
 */
export function detectBill<T extends Charge>(
  rows: readonly T[],
  asOf: string,
): DetectedBill<T> | null {
  const charges = rows.filter((row) => chargeKind(row) !== "move");
  const latest = charges.at(-1);
  if (!latest) return null;
  const share = (kind: ChargeKind) =>
    charges.filter((row) => chargeKind(row) === kind).length * 2 >= charges.length;
  const kind: ChargeKind =
    isSubscriptionCharge(latest) || (share("obligation") && chargeKind(latest) === "obligation")
      ? "obligation"
      : share("everyday")
        ? "everyday"
        : "other";
  const food = charges.filter((row) => foodNames.test(row.category?.trim() ?? ""));
  if (kind === "everyday" && food.length * 2 >= charges.length) return null;
  const current = (
    last: string,
    cadence: Exclude<CashflowCadence, "irregular">,
    extra = 0,
  ): boolean => day(asOf) - day(last) <= cycleDays[cadence] + graceDays[cadence] + extra;

  const read = (series: T[], steady: boolean): DetectedBill<T> | null => {
    const allDates = datesOf(series);
    const last = allDates.at(-1);
    if (!last) return null;
    const label =
      isSubscriptionCharge(latest) || kind === "everyday" || membership(latest)
        ? ("subscription" as const)
        : ("bill" as const);
    // Once a year leaves only two charges in two years of history, so ask that nothing else came
    // from this merchant and that both charges agree.
    if (allDates.length === 2 && steady && series.length === charges.length) {
      const average = day(last) - day(allDates[0] as string);
      if (average >= 350 && average <= 380 && current(last, "yearly"))
        return {
          rows: series,
          cadence: { average, cadence: "yearly", regular: true },
          kind: label,
        };
      return null;
    }
    // A pause or a change of schedule long ago must not hide the schedule charged today.
    const sizes = [allDates.length, 12, 6, 4, 3].filter(
      (size, index, all) => size <= allDates.length && all.indexOf(size) === index,
    );
    for (const size of sizes) {
      const dates = allDates.slice(-size);
      const found = cadenceFromDates(dates);
      if (!found || found.cadence === "irregular") continue;
      const cadence = found.cadence;
      const from = dates[0] as string;
      const inWindow = series.filter((row) => row.transactionDate >= from);
      if (kind === "everyday") {
        // A habit rarely costs the same to the cent on the same day of every month.
        if (
          found.regular &&
          dates.length >= 4 &&
          ["monthly", "quarterly", "yearly"].includes(cadence) &&
          sameDayOfMonth(dates) &&
          current(last, cadence)
        )
          return { rows: inWindow, cadence: { ...found, cadence }, kind: label };
        continue;
      }
      if (found.regular && current(last, cadence))
        return { rows: inWindow, cadence: { ...found, cadence }, kind: label };
      // Rent is often paid by hand, so its day drifts while its amount and month do not.
      if (
        kind === "obligation" &&
        steady &&
        cadence === "monthly" &&
        new Set(dates.map((date) => date.slice(0, 7))).size >= 3 &&
        current(last, cadence, 10)
      )
        return { rows: inWindow, cadence: { ...found, cadence }, kind: label };
    }
    return null;
  };

  if (kind === "obligation") {
    // A utility bill changes every month and a subscription's price goes up.
    const whole = read(charges, false);
    if (whole) return whole;
  }
  const tried = new Set<number>();
  for (const seed of charges.slice(-24).reverse()) {
    if (tried.has(seed.amount)) continue;
    tried.add(seed.amount);
    const tolerance =
      kind === "everyday" ? 0 : Math.min(billTolerance(seed.amount), Math.floor(seed.amount * 0.2));
    const series = charges.filter((row) => Math.abs(row.amount - seed.amount) <= tolerance);
    const found = read(series, true);
    if (found) return found;
  }
  return kind === "obligation" ? null : priceChange(charges, kind, read);
}

/**
 * A bill whose price changed: a steady price, then another one, on the same schedule. Neither price
 * alone has enough charges, or is recent enough, to show the bill.
 */
function priceChange<T extends Charge>(
  charges: readonly T[],
  kind: ChargeKind,
  read: (series: T[], steady: boolean) => DetectedBill<T> | null,
): DetectedBill<T> | null {
  const near = (amount: number) => (row: T) =>
    Math.abs(row.amount - amount) <=
    (kind === "everyday" ? 0 : Math.min(billTolerance(amount), Math.floor(amount * 0.2)));
  for (const { amount } of charges.slice(-6).reverse()) {
    const after = charges.filter(near(amount));
    const start = after[0]?.transactionDate ?? "";
    const earlier = charges.filter((row) => row.transactionDate < start);
    for (const price of new Set(earlier.slice(-12).map((row) => row.amount))) {
      if (price * 2 < amount || amount * 2 < price) continue;
      const before = earlier.filter(near(price));
      // One charge at the new price needs a longer record at the old one.
      if (before.length < (after.length > 1 && kind !== "everyday" ? 2 : 3)) continue;
      const series = [...before, ...after];
      const found = datesOf(series).length > 3 ? read(series, true) : null;
      if (
        found?.cadence.regular &&
        found.rows.length === series.length &&
        ["monthly", "quarterly", "yearly"].includes(found.cadence.cadence)
      )
        return found;
    }
  }
  return null;
}

function membership(row: Charge) {
  return membershipDetails.test(row.providerCategoryDetailed ?? "");
}
