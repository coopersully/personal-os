import { type FinanceSpendingQuery, financeSpendingQuerySchema } from "@personal-os/domain";
export function readSpendingOrigin(value: unknown): FinanceSpendingQuery | null {
  if (typeof value !== "string") return null;
  try {
    return financeSpendingQuerySchema.parse(JSON.parse(value));
  } catch {
    return null;
  }
}
