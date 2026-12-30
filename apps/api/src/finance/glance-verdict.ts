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
  { asOf, today, facts, left, unreconciledAccounts }: Awaited<ReturnType<typeof readPaydayBasis>>,
) {
  const [onboarding] = await tx
    .select({ completedAt: financeOnboardingStates.completedAt })
    .from(financeOnboardingStates)
    .where(eq(financeOnboardingStates.userId, userId));
  const items = await tx
    .select({
      id: financeProviderItems.id,
      syncRecovery: financeProviderItems.syncRecovery,
      syncState: financeProviderItems.syncState,
      syncClaimId: financeProviderItems.syncClaimId,
      syncClaimExpiresAt: financeProviderItems.syncClaimExpiresAt,
      nextSyncAt: financeProviderItems.nextSyncAt,
    })
    .from(financeProviderItems)
    .where(eq(financeProviderItems.userId, userId));
  const connections = new Map(items.map((item) => [item.id, item]));
  const needsUpdate = new Set(
    facts.accounts
      .filter((row) => row.connected && row.includeInPlanning && !row.syncCurrent)
      .map((row) => row.id),
  );
  const waiting = facts.rawAccounts.filter((row) => needsUpdate.has(row.id));
  const gap = waiting.find((row) => row.syncErrorCode === "plaid_account_history_gap");
  const scheduled = (row: Omit<(typeof items)[number], "id" | "syncRecovery"> | undefined) =>
    Boolean(
      row &&
        row.syncState !== "blocked" &&
        ((row.syncClaimId && row.syncClaimExpiresAt && row.syncClaimExpiresAt > asOf) ||
          (row.nextSyncAt && row.nextSyncAt >= asOf)),
    );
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
          connections.get(account.providerItemRecordId)?.syncRecovery === "reconnect",
      )
      .map((account) => account.institution),
    leftToSpend: left,
    historyBlock: gap ? (gap.syncError ?? "Review missing statement dates in Spending") : null,
    syncPending:
      waiting.length > 0 &&
      waiting.every((row) => {
        const parent = row.providerItemRecordId
          ? connections.get(row.providerItemRecordId)
          : undefined;
        return (
          row.syncState !== "blocked" &&
          parent?.syncState !== "blocked" &&
          (scheduled(row) || scheduled(parent))
        );
      }),
    unreconciledAccounts,
  });
}
