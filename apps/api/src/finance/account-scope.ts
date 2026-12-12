import { financeAccounts } from "@personal-os/database";
import { and, eq, isNull } from "drizzle-orm";

/** Excluded accounts remain reviewable. Retired copies are only for historical evidence. */
export function currentFinanceAccounts(userId: string) {
  return and(eq(financeAccounts.userId, userId), isNull(financeAccounts.mergedIntoAccountId));
}
