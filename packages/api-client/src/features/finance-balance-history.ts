import {
  type FinanceBalanceHistory,
  financeBalanceHistoryResponseSchema,
} from "@personal-os/domain";
import type { FinanceRequest } from "./finances.js";

/** The balances banks reported, day by day. */
export function createFinanceBalanceHistoryApi(request: FinanceRequest) {
  return {
    async getFinanceBalanceHistory(): Promise<FinanceBalanceHistory> {
      return financeBalanceHistoryResponseSchema.parse(
        await request("/v1/finances/balance-history"),
      ).balanceHistory;
    },
  };
}
