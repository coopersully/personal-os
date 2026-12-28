import {
  type Database,
  financeOnboardingStates,
  financeProviderItems,
} from "@personal-os/database";
import { projectFinanceGlanceVerdict } from "@personal-os/domain";
import { eq } from "drizzle-orm";
import type { readPaydayBasis } from "./payday-read.js";

/** The answer the screens show for one payday reading: an amount, or why there is none. */
export async function readFinanceGlanceVerdict(
  tx: Pick<Database, "select">,
  userId: string,
  { today, facts, left, unreconciledAccounts }: Awaited<ReturnType<typeof readPaydayBasis>>,
) {
  const [onboarding] = await tx
    .select({ completedAt: financeOnboardingStates.completedAt })
    .from(financeOnboardingStates)
    .where(eq(financeOnboardingStates.userId, userId));
  const items = await tx
    .select({ id: financeProviderItems.id, syncRecovery: financeProviderItems.syncRecovery })
    .from(financeProviderItems)
    .where(eq(financeProviderItems.userId, userId));
  const recovery = new Map(items.map((item) => [item.id, item.syncRecovery]));
  return projectFinanceGlanceVerdict({
    asOf: today,
    // Not set up means onboarding is unfinished and no bank was ever connected.
    setUp: Boolean(onboarding?.completedAt) || facts.synced.length > 0,
    // Only a bank connection that failed in a way reconnecting repairs asks for sign-in.
    // An account's own needs_reauth status also covers a Plaid link not yet completed.
    reconnectInstitutions: facts.synced
      .filter(
        (account) =>
          account.includeInPlanning &&
          account.providerItemRecordId !== null &&
          recovery.get(account.providerItemRecordId) === "reconnect",
      )
      .map((account) => account.institution),
    leftToSpend: left,
    unreconciledAccounts,
  });
}
