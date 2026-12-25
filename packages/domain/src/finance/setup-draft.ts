import { z } from "zod";
import { idSchema } from "../common.js";
import { type FinanceAccountRole, financeAccountRoleKind } from "./account-role.js";
import { classifyFinanceSpendingAccounts, financeSpendingAccount } from "./spending-accounts.js";

/**
 * The guided Finances setup draft: what nohmi found in synced accounts, offered back to the
 * person as yes/no answers. Every value here is observed or derived from observed rows; a
 * value nohmi cannot establish is `null` (or an `unknown` verdict), never a placeholder.
 */
const centsSchema = z.number().int();
const isoDateSchema = z.iso.date();

export const financeSetupPayCadenceSchema = z.enum([
  "weekly",
  "biweekly",
  "semimonthly",
  "monthly",
  "irregular",
]);
export const financeSetupBillCadenceSchema = z.enum([
  "weekly",
  "biweekly",
  "monthly",
  "quarterly",
  "yearly",
  "irregular",
]);

export const financePayrollChangeSchema = z.enum([
  "payroll_switch",
  "job_change",
  "concurrent",
  "split_deposit",
]);
export type FinancePayrollChange = z.infer<typeof financePayrollChangeSchema>;

const payrollTransitionSchema = z
  .object({
    previousId: idSchema,
    currentId: idSchema,
    kind: financePayrollChangeSchema,
    effectiveDate: isoDateSchema.optional(),
  })
  .strict();
export type FinancePayrollTransition = z.infer<typeof payrollTransitionSchema>;

export const financeSetupPaySchema = z.object({
  id: idSchema,
  revision: z.number().int().positive(),
  name: z.string(),
  amountCents: centsSchema,
  cadence: financeSetupPayCadenceSchema,
  nextDate: isoDateSchema.nullable(),
  payCalendarDays: z.array(z.number().int().min(1).max(31)).max(2).nullish(),
  /** Regular cadence observed with high confidence; irregular pay never counts as steady. */
  steady: z.boolean(),
  status: z.enum(["active", "needs_review", "paused"]),
  reviewed: z.boolean().optional(),
  lastDate: isoDateSchema.nullable().optional(),
  accountLabel: z.string().nullable().optional(),
  accountId: idSchema.nullable().optional(),
  currencyCode: z.string().nullable().optional(),
  jobId: idSchema.nullable().optional(),
  transition: payrollTransitionSchema.nullable().optional(),
});
export type FinanceSetupPay = z.infer<typeof financeSetupPaySchema>;

/** How many days after its date a paycheck is still expected instead of missing. */
const payArrivalDays = 3;

/** A confirmed paycheck whose day has come but whose deposit nohmi has not matched yet. */
export function isAwaitedPay(row: Pick<FinanceSetupPay, "nextDate">, asOf: string) {
  if (!row.nextDate || row.nextDate > asOf) return false;
  return toDay(asOf) - toDay(row.nextDate) <= payArrivalDays;
}

/** Only an unresolved current payroll candidate can supersede the old payday.
 * A paused payer, an expired schedule or an uncertain one-off deposit cannot. */
export function needsCurrentPayReview(row: FinanceSetupPay, asOf: string) {
  return (
    row.status !== "paused" &&
    (!row.reviewed || row.status === "needs_review") &&
    row.cadence !== "irregular" &&
    row.nextDate !== null &&
    row.nextDate > asOf
  );
}

/** Bank wording only: an employer can have "interest" in its name too. */
const interestDeposit =
  /\binterest\s+(?:earned|paid|payment|credit|deposit|posted)\b|^(?:(?:monthly|savings|bank|credit|accrued|deposit)\s+)*interest$/i;

/** Interest the bank paid. It is money in, but never a paycheck, and never sets a payday. */
export function isBankInterestDeposit(name: string) {
  return interestDeposit.test(name.trim());
}

/**
 * The deposits that still have to be reviewed before a payday can be trusted. Bank interest is
 * never a paycheck, and a deposit worth less than a tenth of confirmed pay cannot be the job that
 * replaced it. Neither is ever counted, so leaving them unreviewed cannot raise an amount.
 */
export function unresolvedCurrentPay(pay: readonly FinanceSetupPay[], asOf: string) {
  const monthly = (row: FinanceSetupPay) => financeSetupMonthlyCents(row.amountCents, row.cadence);
  const confirmed = Math.max(
    0,
    ...pay.filter((row) => row.reviewed && row.status === "active").map((row) => monthly(row) ?? 0),
  );
  return pay.filter(
    (row) =>
      needsCurrentPayReview(row, asOf) &&
      !isBankInterestDeposit(row.name) &&
      (row.reviewed || (monthly(row) ?? confirmed) * 10 >= confirmed),
  );
}

/**
 * The one deposit to ask "Is this your paycheck?" about: the largest regular unreviewed one, and
 * only while no current pay is confirmed. Null when there is nothing worth asking.
 */
export function suggestedPaycheck(pay: readonly FinanceSetupPay[], asOf: string) {
  if (
    pay.some(
      (row) =>
        row.reviewed &&
        row.status === "active" &&
        row.nextDate &&
        (row.nextDate > asOf || isAwaitedPay(row, asOf)),
    )
  )
    return null;
  const size = (row: FinanceSetupPay) =>
    financeSetupMonthlyCents(row.amountCents, row.cadence) ?? 0;
  return (
    unresolvedCurrentPay(pay, asOf).toSorted(
      (a, b) => size(b) - size(a) || a.id.localeCompare(b.id),
    )[0] ?? null
  );
}

/**
 * Confirmed regular pay that sets the payday window. Pay into a spending account always wins.
 * When every confirmed paycheck lands in savings instead, those paydays set the window, but
 * their money is never counted as money to spend.
 */
export function financePaydaySources<T extends FinanceSetupPay>(
  pay: readonly T[],
  accounts: { spendingIds: readonly string[]; reserveIds: readonly string[] },
): { pay: T[]; landsInSavings: boolean } {
  const regular = pay.filter(
    (row) => row.reviewed && row.status === "active" && row.cadence !== "irregular",
  );
  const spending = regular.filter(
    (row) =>
      row.accountId === undefined ||
      (row.accountId !== null && accounts.spendingIds.includes(row.accountId)),
  );
  if (spending.length) return { pay: spending, landsInSavings: false };
  const savings = regular.filter(
    (row) => row.accountId && accounts.reserveIds.includes(row.accountId),
  );
  return { pay: savings, landsInSavings: savings.length > 0 };
}

/** A partial sum of current jobs must not become the owner's total take-home. */
export function reviewedMonthlyIncome(pay: readonly FinanceSetupPay[], asOf: string) {
  const current = pay.filter((row) => row.reviewed && row.status === "active");
  if (!current.length || unresolvedCurrentPay(pay, asOf).length) return null;
  let total = 0;
  for (const row of current) {
    if (!row.steady || !row.nextDate || row.nextDate <= asOf) return null;
    const monthly = financeSetupMonthlyCents(row.amountCents, row.cadence);
    if (monthly === null) return null;
    total += monthly;
  }
  return total;
}

/** Split components retire together. A payroll switch is a boundary between
 * two pay events even when both events belong to the same job. */
export function splitPayComponents(
  rows: readonly Pick<FinanceSetupPay, "id" | "transition">[],
  sourceId: string,
) {
  const links = new Map<string, string[]>();
  for (const row of rows) {
    const link = row.transition;
    if (link?.kind !== "split_deposit") continue;
    for (const [a, b] of [
      [row.id, link.previousId],
      [link.previousId, row.id],
    ] as const)
      links.set(a, [...(links.get(a) ?? []), b]);
  }
  const ids = new Set([sourceId]);
  for (const id of ids) for (const peer of links.get(id) ?? []) ids.add(peer);
  return ids;
}
export const financeSetupBillSchema = z.object({
  id: idSchema,
  revision: z.number().int().positive(),
  name: z.string(),
  kind: z.enum(["bill", "savings", "subscription"]),
  accountId: idSchema.nullable().optional(),
  currencyCode: z.string().nullable().optional(),
  amountCents: centsSchema,
  cadence: financeSetupBillCadenceSchema,
  nextDate: isoDateSchema.nullable(),
  status: z.enum(["active", "needs_review"]),
  accountLabel: z.string().nullable().optional(),
  /** The newest charges behind this bill, latest first, so the person can see why it is here. */
  recentCharges: z
    .array(z.object({ date: isoDateSchema, amountCents: centsSchema }))
    .max(3)
    .optional(),
});
export type FinanceSetupBill = z.infer<typeof financeSetupBillSchema>;

export const financeSetupNotSpendingSchema = z.object({
  id: z.string(),
  kind: z.enum(["transfer", "card_payment", "refund"]),
  name: z.string(),
  amountCents: centsSchema,
  date: isoDateSchema,
});
export type FinanceSetupNotSpending = z.infer<typeof financeSetupNotSpendingSchema>;

/**
 * An account nohmi had to guess about, shown in the draft so the person can correct it:
 * a cash management account counted as spending money because its connection has no checking
 * account, or a cash account of unknown type left out of the number.
 */
export const financeSetupAccountAssumptionSchema = z.object({
  accountId: idSchema,
  name: z.string(),
  assumption: z.enum(["counted_as_spending", "left_out_unknown_type"]),
});
export type FinanceSetupAccountAssumption = z.infer<typeof financeSetupAccountAssumptionSchema>;

export const financeSetupVerdictSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("estimate"),
    /** Lowest projected spending balance less any confirmed protected floor. May be negative. */
    amountCents: centsSchema,
    untilDate: isoDateSchema,
    /** Every confirmed paycheck lands in savings, so none of it is counted as money to spend. */
    payLandsInSavings: z.literal(true).optional(),
    /** Payday has come and the deposit has not. The amount leaves the paycheck out. */
    waitingForPay: z.literal(true).optional(),
    balanceCents: centsSchema,
    billsBeforePaydayCents: centsSchema,
    billsBeforePaydayCount: z.number().int().nonnegative(),
    /** A setup-only preview includes pending bills that still need the owner’s review. */
    billReviewRequired: z.literal(true).optional(),
    protectedFloorCents: centsSchema.nonnegative().optional(),
    /** What payday holds take off `amountCents`. A hold never makes the estimate negative. */
    heldCents: centsSchema.nonnegative().optional(),
    pendingCents: centsSchema.optional(),
    reflectedCents: centsSchema.optional(),
    spendingAccounts: z
      .array(
        z.object({
          id: idSchema,
          name: z.string(),
          shareBps: z.number().int(),
          amountCents: centsSchema,
          asOf: z.iso.datetime(),
        }),
      )
      .optional(),
    remainingBills: z
      .array(
        z.object({
          key: z.string(),
          name: z.string(),
          date: isoDateSchema,
          amountCents: centsSchema,
        }),
      )
      .optional(),
    /** Connected credit cards whose balances this estimate does not subtract. */
    cardBalancesExcluded: z.boolean(),
    assumptions: z.array(financeSetupAccountAssumptionSchema).max(1000),
  }),
  z.object({
    state: z.literal("unknown"),
    /** `no_spending_account`: no cash account nohmi can tell is spent from. */
    reason: z.enum([
      "no_payday",
      "no_balance",
      "no_spending_account",
      "mixed_currency",
      "unsupported_currency",
      "stale_source",
      "missing_source",
      "unconfirmed_schedule",
      "incomplete_history",
      "balance_review",
    ]),
  }),
]);
export type FinanceSetupVerdict = z.infer<typeof financeSetupVerdictSchema>;

/** Setup reads, and reports on, up to this many months of history. */
export const financeSetupHistoryMonths = 12;

export const financeSetupDraftSchema = z.object({
  asOf: isoDateSchema,
  currencyCode: z.string().nullable(),
  source: z.enum(["none", "syncing", "ready"]),
  reviewRevision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  fundingAccounts: z
    .array(z.object({ id: idSchema, name: z.string(), currencyCode: z.string() }))
    .optional(),
  unavailableReason: z
    .enum([
      "mixed_currency",
      "unsupported_currency",
      "stale_source",
      "missing_source",
      "incomplete_history",
      "unconfirmed_schedule",
    ])
    .optional(),
  /**
   * Consecutive fully covered months immediately before the current month.
   */
  history: z.object({ months: z.number().int().min(0).max(financeSetupHistoryMonths) }),
  verdict: financeSetupVerdictSchema,
  pay: z.array(financeSetupPaySchema),
  bills: z.array(financeSetupBillSchema),
  pastPay: z.array(financeSetupPaySchema).optional(),
  notSpending: z.object({
    items: z.array(financeSetupNotSpendingSchema),
    transferCount: z.number().int().nonnegative(),
    cardPaymentCount: z.number().int().nonnegative(),
    refundCount: z.number().int().nonnegative(),
  }),
  plan: z.object({
    period: z.literal("monthly"),
    /** Complete monthly take-home, or null until every current source has a usable schedule. */
    incomeMonthlyCents: centsSchema.nullable(),
    billsMonthlyCents: centsSchema.nullable(),
    /** Average monthly spending outside bills over `basisMonths` full months. */
    flexibleMonthlyCents: centsSchema.nullable(),
    basisMonths: z.number().int().nonnegative(),
    /**
     * Average monthly spending per category over the same months, split into bill payments
     * and everything else. A budget allocation needs a category, so these weights decide how
     * the confirmed totals are spread. Uncategorized spending has no row here.
     */
    categories: z.array(
      z.object({
        categoryId: idSchema,
        name: z.string().min(1).max(240),
        billsMonthlyCents: centsSchema,
        flexibleMonthlyCents: centsSchema,
      }),
    ),
    /**
     * Bills that come every 3 months or once a year, so the budget sets a share aside each
     * month instead of being surprised when one lands. Included in `billsMonthlyCents`; their
     * charges are left out of the category bill weights so they aren't counted twice.
     */
    setAsides: z.array(
      z.object({
        billId: idSchema,
        name: z.string().min(1).max(240),
        cadence: z.enum(["quarterly", "yearly"]),
        amountCents: centsSchema,
        nextDate: isoDateSchema.nullable(),
        monthlyCents: centsSchema,
        /** The category of its latest charge, when one is in the spending window. */
        categoryId: idSchema.nullable(),
      }),
    ),
  }),
});
export type FinanceSetupDraft = z.infer<typeof financeSetupDraftSchema>;
export type FinanceSetupSetAside = FinanceSetupDraft["plan"]["setAsides"][number];

/** How many days before a month ends setup suggests starting the budget next month instead. */
export const financeSetupLateMonthDays = 7;

/**
 * The months a budget made in setup can start, and the one suggested: this month, unless setup
 * happens in its last seven days, when most of it has already been spent.
 */
export function financeSetupBudgetStart(asOf: string) {
  const [year, month, day] = asOf.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const thisMonth = asOf.slice(0, 7);
  const next = new Date(Date.UTC(year, month, 1));
  const nextMonth = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
  const late = day > lastDay - financeSetupLateMonthDays;
  return { thisMonth, nextMonth, suggested: late ? nextMonth : thisMonth, late };
}
export const financeSetupDraftResponseSchema = z.object({ draft: financeSetupDraftSchema });

const fixSchema = z
  .object({
    amountCents: z.number().int().positive().max(2_147_483_647).optional(),
    nextDate: isoDateSchema.optional(),
  })
  .strict();
const decisionSchema = z
  .object({ id: idSchema, revision: z.number().int().positive(), keep: z.boolean() })
  .extend(fixSchema.shape)
  .strict();

export function nextPayCalendarDate(
  date: string,
  cadence: string,
  days: readonly number[] | null,
): string | null {
  if (cadence === "weekly" || cadence === "biweekly") return nextOccurrence(date, cadence, 1);
  if (cadence !== "monthly" && cadence !== "semimonthly") return null;
  const anchors = days ?? [Number(date.slice(8))];
  if (anchors.length !== (cadence === "monthly" ? 1 : 2)) return null;
  for (const offset of [0, 1]) {
    const start = addMonths(`${date.slice(0, 8)}01`, offset);
    const last = Number(fromDay(toDay(addMonths(start, 1)) - 1).slice(8));
    const dates = anchors.map(
      (day) => start.slice(0, 8) + String(Math.min(day, last)).padStart(2, "0"),
    );
    if (offset === 0 && !dates.includes(date)) return null;
    const next = dates.find((value) => value > date);
    if (next) return next;
  }
  return null;
}

const semimonthlyDaysSchema = z
  .tuple([z.number().int().min(1).max(27), z.number().int().min(2).max(31)])
  .refine(([first, second]) => first < second, "Enter two different days in order.");
/** A corrected pay schedule: how often it arrives, both paydays when twice a month, the next one. */
export const financePayScheduleSchema = z
  .object({
    cadence: financeSetupPayCadenceSchema.exclude(["irregular"]),
    nextDate: isoDateSchema.describe("The next payday, after today."),
    semimonthlyDays: semimonthlyDaysSchema
      .optional()
      .describe(
        "Only for semimonthly pay: both days of the month in order, such as [15, 31]. A day past a month's end means its last day.",
      ),
  })
  .strict()
  .refine(
    ({ cadence, nextDate, semimonthlyDays }) =>
      cadence === "semimonthly"
        ? !!semimonthlyDays && !!nextPayCalendarDate(nextDate, cadence, semimonthlyDays)
        : semimonthlyDays === undefined,
    { message: "Enter two payday numbers including the upcoming date.", path: ["semimonthlyDays"] },
  );
const manualSetupPaySchema = z
  .object({
    accountId: idSchema.optional(),
    name: z.string().trim().min(1).max(160),
    amountCents: z.number().int().positive().max(2_147_483_647),
    cadence: financeSetupPayCadenceSchema.exclude(["irregular"]),
    semimonthlyDays: semimonthlyDaysSchema.optional(),
    nextDate: isoDateSchema,
  })
  .strict();
export type ManualFinanceSetupPay = z.infer<typeof manualSetupPaySchema>;

/** The person's answers to the draft: keep or remove each found item, with optional fixes. */
export const confirmFinanceSetupDraftInputSchema = z
  .object({
    idempotencyKey: z.string().min(8).max(200),
    reviewRevision: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    pay: z
      .array(
        decisionSchema.extend({
          // A deferred source still participates in the reviewed snapshot.
          keep: z.boolean().nullable(),
          semimonthlyDays: semimonthlyDaysSchema.optional(),
        }),
      )
      .max(1000),
    payReview: z
      .object({
        transition: payrollTransitionSchema.optional(),
        unlinkId: idSchema.optional(),
        manual: manualSetupPaySchema.optional(),
      })
      .strict()
      .optional(),
    bills: z.array(decisionSchema).max(1000),
  })
  .strict()
  .superRefine((value, context) => {
    const manual = value.payReview?.manual;
    if (manual) {
      const days = manual.semimonthlyDays;
      if (
        manual.cadence === "semimonthly"
          ? !days ||
            days[0] >= days[1] ||
            !nextPayCalendarDate(manual.nextDate, manual.cadence, days)
          : days !== undefined
      )
        context.addIssue({
          code: "custom",
          message: "Enter two payday numbers including the upcoming date.",
          path: ["payReview", "manual", "semimonthlyDays"],
        });
    }
    const change = value.payReview?.transition;
    const unlink = value.payReview?.unlinkId;
    for (const [index, row] of value.pay.entries()) {
      if (
        row.keep === null &&
        (!value.payReview || !value.reviewRevision || row.id === unlink || row.semimonthlyDays)
      ) {
        context.addIssue({
          code: "custom",
          message: "Defer only unchanged deposits in a current pay review.",
          path: ["pay", index],
        });
      }
    }
    if (unlink && (change || !value.pay.some((row) => row.id === unlink)))
      context.addIssue({
        code: "custom",
        message: "Review the pay source before unlinking it.",
        path: ["payReview", "unlinkId"],
      });
    if (change) {
      const from = value.pay.find((row) => row.id === change.previousId);
      const to = value.pay.find((row) => row.id === change.currentId);
      const both = change.kind === "concurrent" || change.kind === "split_deposit";
      if (!from || !to?.keep || from.keep !== both || from.id === to.id)
        context.addIssue({
          code: "custom",
          message: "Review both pay sources for this change.",
          path: ["payReview", "transition"],
        });
    }

    for (const [field, rows] of [
      ["pay", value.pay],
      ["bills", value.bills],
    ] as const) {
      const ids = new Set<string>();
      for (const [index, row] of rows.entries()) {
        if (ids.has(row.id))
          context.addIssue({ code: "custom", message: "Duplicate item.", path: [field, index] });
        ids.add(row.id);
        if (!row.keep && (row.amountCents !== undefined || row.nextDate !== undefined))
          context.addIssue({
            code: "custom",
            message: "A removed item cannot be fixed.",
            path: [field, index],
          });
      }
    }
  });
export type ConfirmFinanceSetupDraftInput = z.infer<typeof confirmFinanceSetupDraftInputSchema>;

export const confirmFinanceSetupDraftResultSchema = z.object({
  draft: financeSetupDraftSchema,
  profileVersion: z.number().int().positive().nullable(),
});
export type ConfirmFinanceSetupDraftResult = z.infer<typeof confirmFinanceSetupDraftResultSchema>;

/** How often a bill the person adds repeats; irregular bills can't be added by hand. */
export const financeSetupAddBillCadenceSchema = financeSetupBillCadenceSchema.exclude([
  "irregular",
]);
export type FinanceSetupAddBillCadence = z.infer<typeof financeSetupAddBillCadenceSchema>;

/** Adds a bill nohmi missed, from one of the person's own synced charges. */
export const addFinanceSetupBillInputSchema = z
  .object({
    idempotencyKey: z.string().min(8).max(200),
    transactionId: idSchema,
    cadence: financeSetupAddBillCadenceSchema,
  })
  .strict();
export type AddFinanceSetupBillInput = z.infer<typeof addFinanceSetupBillInputSchema>;

export const addFinanceSetupBillResultSchema = z
  .object({
    bill: financeSetupBillSchema,
    /** Earlier charges from the same merchant, now counted as this bill. */
    linkedCharges: z.number().int().nonnegative(),
    categoryName: z.string().nullable(),
    /** True when a bill the person had removed was brought back instead of added again. */
    restored: z.boolean(),
    draft: financeSetupDraftSchema,
  })
  .strict();
export type AddFinanceSetupBillResult = z.infer<typeof addFinanceSetupBillResultSchema>;

/* ---------- projection ---------- */

export interface FinanceSetupDraftInput {
  asOf: string;
  incomeStreams: readonly {
    accountId?: string | null;
    currencyCode?: string | null;
    id: string;
    revision: number;
    displayName: string;
    payCalendarDays?: number[] | null;
    cadence: z.infer<typeof financeSetupPayCadenceSchema>;
    expectedAmountCents: number;
    nextExpectedDate: string | null;
    lastObservedDate?: string | null;
    accountLabel?: string | null;
    reviewed?: boolean;
    jobId?: string | null;
    transition?: FinancePayrollTransition | null;
    confidenceBasisPoints: number;
    status: "active" | "needs_review" | "paused";
  }[];
  obligations: readonly {
    accountId?: string | null;
    currencyCode?: string | null;
    anchorDate?: string | null;
    /** An earlier due date on the bill's own day of the month, when one is known. */
    dueAnchorDate?: string | null;
    id: string;
    revision: number;
    displayName: string;
    merchant: string;
    merchantId: string | null;
    kind: "bill" | "savings" | "subscription";
    cadence: z.infer<typeof financeSetupBillCadenceSchema>;
    expectedAmountCents: number;
    /** How far a charge may differ from the expected amount and still be this bill. */
    amountToleranceCents?: number;
    /**
     * The category of the bill's latest categorized charge over a longer history than
     * `expenses`, for a quarterly or yearly bill that may not have been charged in that window.
     */
    historyCategoryId?: string | null;
    /** The charges this bill was found from, newest first, over that longer history. */
    recentCharges?: readonly { date: string; amountCents: number }[];
    nextExpectedDate: string | null;
    status: "active" | "cancelled" | "needs_review" | "paused";
  }[];
  /** Provider-synced accounts only; manual accounts never reach the setup draft. */
  accounts: readonly {
    id: string;
    kind: "cash" | "investment" | "debt" | "other";
    providerType: string | null;
    /** Provider subtype as synced, e.g. Plaid's "checking" or "cash management". */
    providerSubtype?: string | null;
    /** The bank connection the account arrived through; vaults share their checking's. */
    connectionId?: string | null;
    /** What the person said the account is; it overrides the provider subtype. */
    confirmedRole?: FinanceAccountRole | null;
    name?: string;
    provider?: string;
    connected: boolean;
    syncCurrent: boolean;
    ownershipKnown?: boolean;
    includeInPlanning: boolean;
    balanceCents: number | null;
    currencyCode: string | null;
  }[];
  /** Posted expense rows from synced accounts over the spending window. */
  expenses: readonly {
    accountId?: string | null;
    currencyCode?: string | null;
    id: string;
    date: string;
    amountCents: number;
    sourceAmountCents?: number;
    merchant: string;
    merchantId: string | null;
    categoryId?: string | null;
    categoryName?: string | null;
    notSpending: boolean;
  }[];
  notSpending: readonly z.infer<typeof financeSetupNotSpendingSchema>[];
  /** Explicit complete calendar months (YYYY-MM), including verified zero months. */
  coveredMonths?: readonly string[];
  spendingBlocker?: FinanceSetupDraft["unavailableReason"];
}

/** Whole calendar months from `from` to `to` (ISO dates), counting a month once its day passes. */
export function wholeMonthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = to.split("-").map(Number) as [number, number, number];
  const months = (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
  return Math.max(0, months);
}

const steadyConfidence = 9_000;
type FinanceSetupAccount = FinanceSetupDraftInput["accounts"][number];

/**
 * Splits connected deposit accounts with the shared money-to-spend rule
 * (classifyFinanceSpendingAccounts). A checking account left out of planning still marks its
 * connection as having checking; only planned accounts land in the spending or reserve lists.
 * Setup only sees synced accounts, so every one is a provider account here.
 */
function classifySetupDeposits(accounts: readonly FinanceSetupAccount[]) {
  // What the person confirmed wins over the synced kind and type.
  const deposits = accounts.filter((account) =>
    account.confirmedRole
      ? financeAccountRoleKind(account.confirmedRole) === "cash"
      : account.kind === "cash" &&
        (account.providerType === "depository" || account.providerType === null),
  );
  const split = classifyFinanceSpendingAccounts(
    deposits.map((account) =>
      financeSpendingAccount({ ...account, provider: account.provider ?? "synced" }),
    ),
  );
  return { deposits: deposits.filter((row) => row.connected), split };
}

/**
 * The combined balance of connected reserve accounts (savings, money market, CD, HSA, and vaults
 * on a connection with checking), or null when there are none or any balance or currency is
 * unknown. Checking never counts as a reserve.
 */
export function financeSetupReserveCents(accounts: readonly FinanceSetupAccount[]): number | null {
  const { deposits, split } = classifySetupDeposits(accounts);
  const reserveIds = new Set(split.reserveIds);
  const reserves = deposits.filter((account) => reserveIds.has(account.id));
  if (
    !reserves.length ||
    reserves.some(
      (account) =>
        account.balanceCents === null ||
        account.currencyCode !== "USD" ||
        !account.syncCurrent ||
        account.ownershipKnown === false,
    )
  )
    return null;
  if (new Set(reserves.map((account) => account.currencyCode)).size !== 1) return null;
  return reserves.reduce((sum, account) => sum + (account.balanceCents ?? 0), 0);
}

const monthlyFactor: Record<string, number | null> = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  semimonthly: 2,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
  irregular: null,
};
const stepDays: Record<string, number | null> = { weekly: 7, biweekly: 14 };

/** A merchant name with case, punctuation and store or reference numbers taken out. */
/** How far a charge may differ from a bill's expected amount and still be that bill. */
export function financeSetupBillTolerance(bill: {
  expectedAmountCents: number;
  amountToleranceCents?: number;
}): number {
  return bill.amountToleranceCents ?? Math.max(300, Math.round(bill.expectedAmountCents * 0.08));
}

/**
 * True when a charge is a payment of the bill: the bill's merchant, near the bill's own amount.
 * The merchant's other charges (an everyday Amazon order beside a Prime bill) are not.
 */
export function financeSetupChargeIsBill(
  bill: {
    accountId?: string | null;
    currencyCode?: string | null;
    cadence?: string;
    anchorDate?: string | null;
    merchant: string;
    merchantId: string | null;
    expectedAmountCents: number;
    amountToleranceCents?: number;
  },
  charge: {
    merchant: string;
    merchantId: string | null;
    amountCents: number;
    sourceAmountCents?: number;
    accountId?: string | null;
    currencyCode?: string | null;
    date?: string;
  },
): boolean {
  if (bill.accountId && bill.accountId !== charge.accountId) return false;
  if (bill.currencyCode && bill.currencyCode !== charge.currencyCode) return false;
  if (
    bill.anchorDate &&
    bill.cadence &&
    charge.date &&
    !matchesFinanceBillDate(bill.anchorDate, bill.cadence, charge.date)
  )
    return false;
  const sameMerchant =
    (bill.merchantId !== null && charge.merchantId === bill.merchantId) ||
    merchantKey(charge.merchant) === merchantKey(bill.merchant);
  return (
    sameMerchant &&
    Math.abs((charge.sourceAmountCents ?? charge.amountCents) - bill.expectedAmountCents) <=
      financeSetupBillTolerance(bill)
  );
}

export function financeBillMerchantKey(merchant: string) {
  return merchant
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[*#]\d+\b/g, " ")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
}
const merchantKey = financeBillMerchantKey;

const monthsBetween = (anchor: string, date: string) =>
  (Number(date.slice(0, 4)) - Number(anchor.slice(0, 4))) * 12 +
  Number(date.slice(5, 7)) -
  Number(anchor.slice(5, 7));
const cadenceMonths = (cadence: string) =>
  cadence === "monthly" ? 1 : cadence === "quarterly" ? 3 : cadence === "yearly" ? 12 : null;

/** Short posting delays should not move the recurrence anchor. A second
 * charge within the same slot needs a separate decision. */
export function matchesFinanceBillDate(anchor: string, cadence: string, date: string) {
  if (date === anchor) return true;
  const diff = toDay(date) - toDay(anchor);
  const days = stepDays[cadence];
  const months = monthsBetween(anchor, date);
  const interval = cadenceMonths(cadence);
  if (!days && !interval) return false;
  const index = days ? Math.round(diff / days) : Math.round(months / (interval as number));
  return [index - 1, index, index + 1].some((i) => {
    if (!i) return false;
    const expected = nextOccurrence(anchor, cadence, i);
    return expected !== null && Math.abs(toDay(expected) - toDay(date)) <= (days === 7 ? 2 : 3);
  });
}
const toDay = (value: string) => Date.parse(`${value}T00:00:00Z`) / 86_400_000;
const fromDay = (value: number) => new Date(value * 86_400_000).toISOString().slice(0, 10);
function addMonths(value: string, months: number) {
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}
function nextOccurrence(date: string, cadence: string, index: number): string | null {
  const step = stepDays[cadence];
  if (step) return fromDay(toDay(date) + step * index);
  // A single date cannot tell us the second day of a twice-monthly schedule.
  if (cadence === "semimonthly") return index === 0 ? date : null;
  const months = cadenceMonths(cadence);
  return months === null ? (index === 0 ? date : null) : addMonths(date, months * index);
}

/** February's shorter month does not move a bill to the 28th forever.
 * A deliberately edited date starts a new cadence instead of being overridden. */
function billCalendar(date: string, cadence: string, anchor?: string | null) {
  const step = cadenceMonths(cadence);
  if (step && anchor && anchor < date) {
    const months = monthsBetween(anchor, date);
    if (months % step === 0 && addMonths(anchor, months) === date)
      return { start: anchor, offset: months / step };
  }
  return { start: date, offset: 0 };
}

/** The first of `anchors` whose day of the month a bill due on `date` still keeps, if any does. */
export function financeSetupBillAnchor(
  date: string | null,
  cadence: string,
  ...anchors: readonly (string | null | undefined)[]
): string | null {
  if (!date) return null;
  return (
    anchors.find((anchor) => anchor && billCalendar(date, cadence, anchor).start === anchor) ?? null
  );
}

/**
 * The next expected date of a bill last charged on `last`: one step after it, moved forward a
 * step at a time until it's on or after `asOf`.
 */
export function financeSetupNextDateAfter(
  last: string,
  cadence: FinanceSetupAddBillCadence,
  asOf: string,
  anchor?: string | null,
): string {
  const calendar = billCalendar(last, cadence, anchor);
  for (let index = 1; index < 1_000; index += 1) {
    const date = nextOccurrence(calendar.start, cadence, calendar.offset + index) as string;
    if (date >= asOf) return date;
  }
  return asOf;
}

/** Expected dates of an item in [from, until), stepping forward from its next expected date. */
export function financeSetupOccurrencesBetween(
  nextDate: string | null,
  cadence: string,
  from: string,
  until: string,
  anchor?: string | null,
): string[] {
  if (!nextDate) return [];
  const calendar = billCalendar(nextDate, cadence, anchor);
  const dates: string[] = [];
  for (let index = 0; index < 60; index += 1) {
    const date = nextOccurrence(calendar.start, cadence, calendar.offset + index);
    if (date === null || date >= until) break;
    if (date >= from) dates.push(date);
  }
  return dates;
}

export function financeSetupMonthlyCents(amountCents: number, cadence: string): number | null {
  const factor = monthlyFactor[cadence];
  return factor === null || factor === undefined ? null : Math.round(amountCents * factor);
}

const monthStart = (value: string) => `${value.slice(0, 7)}-01`;

/** The facts the left-to-spend verdict reads: pay, bills and synced accounts. */
export type FinanceLeftToSpendInput = Pick<
  FinanceSetupDraftInput,
  "asOf" | "incomeStreams" | "obligations" | "accounts"
>;

export interface FinanceLeftToSpend {
  source: FinanceSetupDraft["source"];
  currencyCode: string | null;
  pay: FinanceSetupPay[];
  pastPay: FinanceSetupPay[];
  /** An explicit unpaid occurrence retains its original date, even when overdue. */
  bills: (FinanceSetupBill & { outstanding?: boolean })[];
  verdict: FinanceSetupVerdict;
}

/**
 * The shared "how much is left until payday" answer: synced spending cash less bills expected
 * before the next regular payday, or the reason nohmi cannot tell. Guided setup and the
 * Finances glance both read it; neither recomputes it. Pure; the caller supplies every row.
 */
export function projectFinanceLeftToSpend(input: FinanceLeftToSpendInput): FinanceLeftToSpend {
  const synced = input.accounts.filter((account) => account.connected && account.includeInPlanning);
  const source = !synced.length
    ? "none"
    : synced.every((account) => account.syncCurrent)
      ? "ready"
      : "syncing";
  const debtIds = new Set(
    input.accounts.filter((row) => row.kind === "debt").map((account) => account.id),
  );
  const payRows: FinanceSetupPay[] = input.incomeStreams
    // Asking whether bank interest, or a refund or payment on a card, is pay only wastes a tap.
    .filter(
      (row) =>
        row.reviewed ||
        !(isBankInterestDeposit(row.displayName) || (row.accountId && debtIds.has(row.accountId))),
    )
    .map((row) => ({
      id: row.id,
      revision: row.revision,
      name: row.displayName,
      amountCents: row.expectedAmountCents,
      cadence: row.cadence,
      nextDate: row.nextExpectedDate,
      payCalendarDays: row.payCalendarDays,
      steady: row.cadence !== "irregular" && row.confidenceBasisPoints >= steadyConfidence,
      status: row.status,
      reviewed: row.reviewed,
      lastDate: row.lastObservedDate,
      accountLabel: row.accountLabel,
      accountId: row.accountId,
      currencyCode: row.currencyCode,
      jobId: row.jobId,
      transition: row.transition,
    }))
    .sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name));
  const pay = payRows.filter((row) => row.status !== "paused");
  const pastPay = payRows.filter((row) => row.status === "paused");
  const bills: FinanceSetupBill[] = input.obligations
    .filter((row) => row.status === "active" || row.status === "needs_review")
    .map((row) => ({
      id: row.id,
      revision: row.revision,
      name: row.displayName,
      kind: row.kind,
      accountId: row.accountId,
      currencyCode: row.currencyCode,
      amountCents: row.expectedAmountCents,
      cadence: row.cadence,
      nextDate: row.nextExpectedDate,
      status: row.status === "active" ? ("active" as const) : ("needs_review" as const),
    }))
    .sort((a, b) => (a.nextDate ?? "9999").localeCompare(b.nextDate ?? "9999"));

  // Spendable cash is checking. A cash management account (a bank vault, or a brokerage cash
  // account) is a reserve when its connection also has checking; alone, it is counted and shown
  // as an assumption. Cash of unknown type is left out and shown, never silently counted.
  const { deposits: connectedDeposits, split } = classifySetupDeposits(input.accounts);
  const deposits = connectedDeposits.filter((account) => account.includeInPlanning);
  const spendingIds = new Set(split.spendingIds);
  const cash = deposits.filter((account) => spendingIds.has(account.id));
  const assumptions: FinanceSetupAccountAssumption[] = split.assumptions.map((row) => ({
    accountId: row.accountId,
    name:
      row.name ?? (row.assumption === "counted_as_spending" ? "Cash management" : "Cash account"),
    assumption: row.assumption,
  }));
  const currencies = new Set(synced.map((account) => account.currencyCode));
  const currencyCode = currencies.size === 1 ? ([...currencies][0] ?? null) : null;
  const unavailableReason = financeSetupBlocker(input);
  const paydays = financePaydaySources(pay, split);
  // On payday, and for a few days after, the estimate runs to today and leaves the paycheck out.
  const waitingForPay = paydays.pay.some((row) => isAwaitedPay(row, input.asOf));
  const upcoming = paydays.pay
    .filter((row) => row.nextDate && row.nextDate > input.asOf)
    .map((row) => row.nextDate as string)
    .sort()[0];
  const payday = waitingForPay ? input.asOf : upcoming;
  let verdict: FinanceSetupVerdict;
  if (unavailableReason) verdict = { state: "unknown", reason: unavailableReason };
  else if (!payday) verdict = { state: "unknown", reason: "no_payday" };
  else if (unresolvedCurrentPay(pay, input.asOf).length)
    verdict = { state: "unknown", reason: "unconfirmed_schedule" };
  else if (!cash.length)
    verdict = {
      state: "unknown",
      reason: deposits.length ? "no_spending_account" : "no_balance",
    };
  else if (cash.some((account) => account.balanceCents === null))
    verdict = { state: "unknown", reason: "no_balance" };
  else {
    const balanceCents = cash.reduce((sum, account) => sum + (account.balanceCents ?? 0), 0);
    let billsBeforePaydayCents = 0;
    let billsBeforePaydayCount = 0;
    const anchors = new Map(
      input.obligations.map((row) => [row.id, row.dueAnchorDate ?? row.anchorDate]),
    );
    let chargedToCard = false;
    const cardIds = new Set(
      input.accounts.filter((account) => account.kind === "debt").map((account) => account.id),
    );
    for (const bill of bills) {
      // A bill charged to a card never leaves checking on its date. The card's balance is named
      // as left out, so reserving the charge as well would count it twice once the card is paid.
      if (bill.accountId && cardIds.has(bill.accountId)) {
        chargedToCard = true;
        continue;
      }
      const dates = financeSetupOccurrencesBetween(
        bill.nextDate,
        bill.cadence,
        input.asOf,
        fromDay(toDay(payday) + 1),
        anchors.get(bill.id),
      );
      billsBeforePaydayCents += dates.length * bill.amountCents;
      billsBeforePaydayCount += dates.length;
    }
    verdict = {
      state: "estimate",
      amountCents: balanceCents - billsBeforePaydayCents,
      untilDate: payday,
      ...(paydays.landsInSavings ? { payLandsInSavings: true } : {}),
      ...(waitingForPay ? { waitingForPay: true } : {}),
      balanceCents,
      billsBeforePaydayCents,
      billsBeforePaydayCount,
      cardBalancesExcluded:
        chargedToCard ||
        synced.some((account) => account.kind === "debt" && account.providerType === "credit"),
      assumptions,
    };
  }
  return { source, currencyCode, pay, pastPay, bills, verdict };
}

/** A source can be shown for correction while its amounts remain ineligible.
 * Never let a filtered balance silently certify other units or missing accounts. */
export function financeSetupBlocker(
  input: FinanceLeftToSpendInput & { expenses?: FinanceSetupDraftInput["expenses"] },
): FinanceSetupDraft["unavailableReason"] {
  const included = input.accounts.filter((row) => row.includeInPlanning);
  if (!included.length)
    return input.incomeStreams.some(
      (row) => row.reviewed && row.status === "active" && row.accountId !== undefined,
    )
      ? "missing_source"
      : undefined;
  const accounts = new Map(included.map((row) => [row.id, row]));
  const currencies = new Set(included.map((row) => row.currencyCode));
  if (currencies.size > 1) return "mixed_currency";
  if (!currencies.has("USD")) return "unsupported_currency";
  if (included.some((row) => !row.connected)) return "missing_source";
  if (included.some((row) => !row.syncCurrent)) return "stale_source";
  if (included.some((row) => row.ownershipKnown === false)) return "missing_source";
  const contributions = [
    ...input.incomeStreams.filter((row) => row.reviewed && row.status === "active"),
    ...input.obligations.filter((row) => row.status === "active" || row.status === "needs_review"),
    ...(input.expenses ?? []).filter((row) => !row.notSpending),
  ];
  for (const row of contributions) {
    if (row.accountId === undefined && row.currencyCode === undefined) continue;
    const account = row.accountId ? accounts.get(row.accountId) : null;
    if (!account?.connected) return "missing_source";
    if (row.currencyCode !== "USD")
      return row.currencyCode ? "mixed_currency" : "unsupported_currency";
  }
  return undefined;
}

/** Projects the setup draft from synced facts. Pure; the caller supplies every row. */
export function projectFinanceSetupDraft(input: FinanceSetupDraftInput): FinanceSetupDraft {
  const { source, currencyCode, pay, pastPay, verdict, ...left } = projectFinanceLeftToSpend(input);
  const unavailableReason = financeSetupBlocker(input) ?? input.spendingBlocker;
  const { split } = classifySetupDeposits(input.accounts);
  const fundingAccounts = input.accounts
    .filter(
      (row) =>
        row.connected &&
        split.spendingIds.includes(row.id) &&
        row.syncCurrent &&
        row.ownershipKnown !== false &&
        row.currencyCode === "USD",
    )
    .map((row) => ({ id: row.id, name: row.name ?? "Checking", currencyCode: "USD" }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const keptObligations = input.obligations.filter(
    (row) => row.status === "active" || row.status === "needs_review",
  );

  const accountNames = new Map(input.accounts.map((row) => [row.id, row.name ?? null]));
  const obligationsById = new Map(keptObligations.map((row) => [row.id, row]));
  const bills = left.bills.map((bill) => {
    const row = obligationsById.get(bill.id);
    return {
      ...bill,
      accountLabel: bill.accountId ? (accountNames.get(bill.accountId) ?? null) : null,
      recentCharges: (
        row?.recentCharges ??
        input.expenses.filter(
          (expense) => expense.amountCents > 0 && row && financeSetupChargeIsBill(row, expense),
        )
      )
        .toSorted((a, b) => b.date.localeCompare(a.date))
        .slice(0, 3)
        .map(({ date, amountCents }) => ({ date, amountCents })),
    };
  });
  const billsMonthlyCents = bills.reduce(
    (sum, row) => sum + (financeSetupMonthlyCents(row.amountCents, row.cadence) ?? 0),
    0,
  );
  // A charge is a bill payment only when it is near the bill's amount. A merchant also used for
  // everyday spending (Amazon, Venmo) keeps its other charges in flexible spending.
  const billAmounts = new Map<string, typeof keptObligations>();
  for (const row of keptObligations) {
    for (const key of [
      row.merchantId ? `id:${row.merchantId}` : null,
      `name:${merchantKey(row.merchant)}`,
    ]) {
      if (key) billAmounts.set(key, [...(billAmounts.get(key) ?? []), row]);
    }
  }
  const currentMonth = monthStart(input.asOf);
  const covered = new Set(input.coveredMonths);
  const history: string[] = [];
  for (let offset = 1; offset <= financeSetupHistoryMonths; offset++) {
    const start = addMonths(currentMonth, -offset);
    if (!covered.has(start.slice(0, 7))) break;
    history.push(start);
  }
  const fullMonths = history.slice(0, 3);
  const isBill = (row: FinanceSetupDraftInput["expenses"][number]) =>
    [
      ...(row.merchantId ? (billAmounts.get(`id:${row.merchantId}`) ?? []) : []),
      ...(billAmounts.get(`name:${merchantKey(row.merchant)}`) ?? []),
    ].some((bill) => financeSetupChargeIsBill(bill, row));
  const setAsideRows = keptObligations.filter(
    (row) => row.cadence === "quarterly" || row.cadence === "yearly",
  );
  const chargesOf = (row: (typeof keptObligations)[number]) =>
    input.expenses.filter((expense) => financeSetupChargeIsBill(row, expense));
  const setAsideCharges = new Set(setAsideRows.flatMap((row) => chargesOf(row).map((e) => e.id)));
  const setAsides = setAsideRows
    .map((row) => {
      const latest = chargesOf(row)
        .filter((expense) => expense.categoryId)
        .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))[0];
      return {
        billId: row.id,
        name: row.displayName,
        cadence: row.cadence as "quarterly" | "yearly",
        amountCents: row.expectedAmountCents,
        nextDate: row.nextExpectedDate,
        monthlyCents: financeSetupMonthlyCents(row.expectedAmountCents, row.cadence) ?? 0,
        // A yearly bill seldom has a charge in the spending window, so fall back to the
        // category its charges had over the bill's longer history.
        categoryId: latest?.categoryId ?? row.historyCategoryId ?? null,
      };
    })
    .sort(
      (a, b) =>
        (a.nextDate ?? "9999").localeCompare(b.nextDate ?? "9999") || a.name.localeCompare(b.name),
    );
  const basis = input.expenses.filter(
    (row) => !row.notSpending && fullMonths.includes(monthStart(row.date)),
  );
  const flexibleTotal = basis
    .filter((row) => !isBill(row))
    .reduce((sum, row) => sum + row.amountCents, 0);
  const byCategory = new Map<string, { name: string; bills: number; flexible: number }>();
  for (const row of basis) {
    if (!row.categoryId || !row.categoryName) continue;
    const entry = byCategory.get(row.categoryId) ?? {
      name: row.categoryName,
      bills: 0,
      flexible: 0,
    };
    // A set-aside's charge is budgeted on its own line, never in its category's bills.
    if (setAsideCharges.has(row.id)) continue;
    if (isBill(row)) entry.bills += row.amountCents;
    else entry.flexible += row.amountCents;
    byCategory.set(row.categoryId, entry);
  }
  const categories = fullMonths.length
    ? [...byCategory.entries()]
        .map(([categoryId, entry]) => ({
          categoryId,
          name: entry.name,
          billsMonthlyCents: Math.max(0, Math.round(entry.bills / fullMonths.length)),
          flexibleMonthlyCents: Math.max(0, Math.round(entry.flexible / fullMonths.length)),
        }))
        .filter((row) => row.billsMonthlyCents + row.flexibleMonthlyCents > 0)
        .sort(
          (a, b) =>
            b.billsMonthlyCents +
              b.flexibleMonthlyCents -
              (a.billsMonthlyCents + a.flexibleMonthlyCents) || a.name.localeCompare(b.name),
        )
    : [];

  const notSpending = [...input.notSpending].sort(
    (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
  );
  const count = (kind: FinanceSetupNotSpending["kind"]) =>
    notSpending.filter((row) => row.kind === kind).length;
  return {
    asOf: input.asOf,
    fundingAccounts,
    unavailableReason,
    currencyCode,
    source,
    history: {
      months: history.length,
    },
    verdict,
    pay,
    pastPay,
    bills,
    notSpending: {
      items: notSpending.slice(0, 20),
      transferCount: count("transfer"),
      cardPaymentCount: count("card_payment"),
      refundCount: count("refund"),
    },
    plan: unavailableReason
      ? {
          period: "monthly",
          incomeMonthlyCents: null,
          billsMonthlyCents: null,
          flexibleMonthlyCents: null,
          basisMonths: 0,
          categories: [],
          setAsides: [],
        }
      : {
          period: "monthly",
          incomeMonthlyCents: reviewedMonthlyIncome(pay, input.asOf),
          billsMonthlyCents,
          flexibleMonthlyCents: fullMonths.length
            ? Math.max(0, Math.round(flexibleTotal / fullMonths.length))
            : null,
          basisMonths: fullMonths.length,
          categories,
          setAsides,
        },
  };
}
