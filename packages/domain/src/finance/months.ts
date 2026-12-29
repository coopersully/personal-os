import { z } from "zod";
import { idSchema } from "../common.js";

/** Finished months the average reads, and the pictures draw beside this one. */
export const financeMonthsAveraged = 6;
/** Late charges still land in the first days of the next month, so a month is finished on this day. */
export const financeMonthFinishedDay = 4;

const cents = z.number().int();
const isoDate = z.iso.date();
const isoMonthSchema = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);

export const financeMonthStateSchema = z.enum([
  /** Over, and its late charges have had time to land. The only state an average reads. */
  "finished",
  /** Over, but late charges may still land. */
  "settling",
  "current",
  /** The banks' own history starts partway through it. */
  "partial",
  /** A bank left some of its days out. */
  "gap",
  /** Some of its entries can't be reconciled, so it has no totals. */
  "unreadable",
]);
export type FinanceMonthState = z.infer<typeof financeMonthStateSchema>;

const categorySchema = z.object({
  /** A stable name for the row. `categoryIds` holds the person's own categories behind it. */
  id: z.string(),
  name: z.string(),
  categoryIds: z.array(idSchema.nullable()),
  cents,
  /** The part of `cents` that went to the person's bills and subscriptions. */
  billCents: cents,
});
const shopSchema = z.object({ name: z.string(), cents, count: z.number().int().nonnegative() });
const sourceSchema = z.object({
  name: z.string(),
  kind: z.enum(["pay", "interest", "other"]),
  cents,
  count: z.number().int().positive(),
});
const paycheckSchema = z.object({ name: z.string(), date: isoDate, cents });

export const financeMonthNoteSchema = z.object({
  kind: z.enum(["paychecks", "one_off", "category", "markets", "pay_coming", "bills_coming"]),
  title: z.string(),
  detail: z.string(),
  /** The category it is about, when it is about one. */
  categoryId: z.string().nullable(),
  transactionId: idSchema.nullable(),
});
export type FinanceMonthNote = z.infer<typeof financeMonthNoteSchema>;

const totalsSchema = z.object({
  /** Pay, interest and other real income. Never refunds, paybacks or moves between accounts. */
  inCents: cents,
  /** The same figure the Spending page shows for these dates: refunds off, pending included. */
  outCents: cents,
  /** What came in, less what went out. Money moved to savings or investments is still kept. */
  keptCents: cents,
  billsCents: cents,
});

export const financeMonthTotalsSchema = z.object({
  month: isoMonthSchema,
  from: isoDate,
  through: isoDate,
  state: financeMonthStateSchema,
  /** Null only when the month is `unreadable`. */
  totals: totalsSchema.nullable(),
  pendingCents: cents,
  /** The monthly close proved this month against the banks' own records. */
  checked: z.boolean(),
  categories: z.array(categorySchema.extend({ shops: z.array(shopSchema) })),
  sources: z.array(sourceSchema),
  paychecks: z.array(paycheckSchema),
  /** Money in that is not income. */
  notIncome: z.object({
    paidBackCents: cents,
    betweenAccountsCents: cents,
    /** Deposits nohmi can't call income, such as money from a person. */
    unsortedCents: cents,
  }),
  /** How net worth moved. Null when an account's balance at either end isn't known. */
  netWorth: z
    .object({
      endCents: cents,
      changeCents: cents,
      /** The change saving doesn't explain: markets, and values that moved by themselves. */
      marketsCents: cents,
      /** A balance was worked back from transactions instead of reported by the bank. */
      workedOut: z.boolean(),
    })
    .nullable(),
  /** What is still coming this month. Null for a month that is over. */
  expected: z
    .object({
      paychecks: z.array(paycheckSchema),
      bills: z.array(paycheckSchema),
      inCents: cents,
      /** Null until there is a usual month to go by. */
      outCents: cents.nullable(),
      keptCents: cents.nullable(),
    })
    .nullable(),
  /** The account and days a `gap` month is missing. */
  gap: z
    .object({ accountId: idSchema, accountName: z.string(), from: isoDate, through: isoDate })
    .nullable(),
  /** What made this month different, the most important first. */
  notes: z.array(financeMonthNoteSchema),
});
export type FinanceMonth = z.infer<typeof financeMonthTotalsSchema>;

export const financeMonthsSchema = z.object({
  asOf: isoDate,
  timezone: z.string(),
  currencyCode: z.literal("USD"),
  history: z.object({
    /** The first day any bank reported. */
    from: isoDate.nullable(),
    /** A bank hasn't sent its past yet, so there is no average. */
    loading: z.boolean(),
  }),
  /** Oldest first, ending with this month. */
  months: z.array(financeMonthTotalsSchema).max(financeMonthsAveraged + 1),
  /** A usual month. Null until one month has finished. */
  average: totalsSchema
    .extend({
      months: z.array(isoMonthSchema).min(1),
      categories: z.array(categorySchema),
      sources: z.array(sourceSchema),
      notIncome: financeMonthTotalsSchema.shape.notIncome,
      /** Paychecks in most months, and what those months bring in from pay. */
      paychecks: z.object({ count: z.number().int().nonnegative(), cents }),
      netWorth: z
        .object({ changeCents: cents, marketsCents: cents, months: z.array(isoMonthSchema).min(1) })
        .nullable(),
    })
    .nullable(),
  /** Worth knowing across the averaged months. */
  notes: z.array(financeMonthNoteSchema),
});
export type FinanceMonths = z.infer<typeof financeMonthsSchema>;
export type FinanceMonthsAverage = NonNullable<FinanceMonths["average"]>;
export const financeMonthsResponseSchema = z.object({ months: financeMonthsSchema });

const providerCategoryLabels: Record<string, string> = {
  FOOD_AND_DRINK: "Food & Drink",
  GENERAL_MERCHANDISE: "Shopping",
  TRANSFER_IN: "Transfers",
  TRANSFER_OUT: "Transfers",
};
/** The provider's category codes. Only these are reworded; `HSA` stays a name a person chose. */
const providerCategoryCodes = new Set([
  "BANK_FEES",
  "ENTERTAINMENT",
  "FOOD_AND_DRINK",
  "GENERAL_MERCHANDISE",
  "GENERAL_SERVICES",
  "GOVERNMENT_AND_NON_PROFIT",
  "HOME_IMPROVEMENT",
  "INCOME",
  "LOAN_PAYMENTS",
  "MEDICAL",
  "OTHER",
  "PERSONAL_CARE",
  "RENT_AND_UTILITIES",
  "TRANSFER_IN",
  "TRANSFER_OUT",
  "TRANSPORTATION",
  "TRAVEL",
]);
export const isFinanceProviderCategoryCode = (name: string) => providerCategoryCodes.has(name);

/**
 * A category stored under a provider's raw code (`RENT_AND_UTILITIES`) reads as words. Names a
 * person typed are left exactly as written; the stored name is still what a write sends.
 */
export function financeCategoryLabel(name: string | null | undefined): string {
  if (!name) return "Uncategorized";
  if (providerCategoryLabels[name]) return providerCategoryLabels[name];
  if (!providerCategoryCodes.has(name)) return name;
  return name
    .toLowerCase()
    .split("_")
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}
