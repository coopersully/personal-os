import { type FinanceMonths, financeMonthsResponseSchema } from "@personal-os/domain";
import type { FinanceRequest } from "./finances.js";

/** What came in, went out and was kept in each month, and a usual month. */
export function createFinanceMonthsApi(request: FinanceRequest) {
  return {
    async getFinanceMonths(): Promise<FinanceMonths> {
      return financeMonthsResponseSchema.parse(await request("/v1/finances/months")).months;
    },
  };
}
