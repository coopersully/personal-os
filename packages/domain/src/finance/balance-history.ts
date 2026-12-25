import { z } from "zod";
import { idSchema } from "../common.js";

const isoDateSchema = z.iso.date();
/** How far back the balance history reads. */
export const financeBalanceHistoryDays = 400;

export const financeBalanceHistorySchema = z.object({
  asOf: isoDateSchema,
  /**
   * The last balance the bank reported each day, oldest first, unadjusted for ownership share. A day
   * is left out when nothing changed since the one before, so a balance holds until the next point.
   */
  points: z.array(
    z.object({
      accountId: idSchema,
      date: isoDateSchema,
      balanceCents: z.number().int(),
      currencyCode: z.string().nullable(),
    }),
  ),
});
export type FinanceBalanceHistory = z.infer<typeof financeBalanceHistorySchema>;
export const financeBalanceHistoryResponseSchema = z.object({
  balanceHistory: financeBalanceHistorySchema,
});
