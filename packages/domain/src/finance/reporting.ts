import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import { maintenanceRunStatusSchema } from "../maintenance.js";

export const financeSnapshotSchema = z.object({
  accounts: z.object({
    current: z.number().int().nonnegative(),
    needingAttention: z.number().int().nonnegative(),
  }),
  asOf: isoDateTimeSchema,
  budget: z.object({
    activeVersionId: idSchema.nullable(),
    allocated: z.number().finite().nonnegative().nullable(),
    /** Approved spending allocations less posted personal spending, independent of cash. */
    remaining: z.number().finite().nullable(),
    spendingLimit: z.number().finite().nonnegative().nullable().optional(),
    unallocated: z.number().finite().nullable().optional(),
    draftVersionId: idSchema.nullable().optional(),
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/u)
      .optional(),
    spent: z.number().finite().nonnegative().nullable(),
  }),
  cash: z.number().finite().nullable(),
  debt: z.number().finite().nullable(),
  inbox: z.object({
    awaitingInput: z.number().int().nonnegative(),
    open: z.number().int().nonnegative(),
  }),
  investments: z.number().finite().nullable(),
  ledger: z.object({
    reconciledThrough: z.iso.date().nullable(),
    trustworthy: z.boolean(),
  }),
  netWorth: z.number().finite().nullable(),
});
export type FinanceSnapshot = z.infer<typeof financeSnapshotSchema>;

export const financeMaintenanceHistoryQuerySchema = z.object({
  cursor: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: maintenanceRunStatusSchema.optional(),
});
export type FinanceMaintenanceHistoryQuery = z.infer<typeof financeMaintenanceHistoryQuerySchema>;
