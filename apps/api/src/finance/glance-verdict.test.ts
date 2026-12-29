import { financeOnboardingStates } from "@personal-os/database";
import { expect, it } from "vitest";
import { readFinanceGlanceVerdict } from "./glance-verdict.js";

const asOf = new Date("2026-12-29T12:00:00Z");
type VerdictParameters = Parameters<typeof readFinanceGlanceVerdict>;

/** A linked account can need fresh balances even before its parent connection is recorded. */
async function waitingForBalance(account: {
  syncErrorCode?: string;
  syncClaimId?: string;
  syncClaimExpiresAt?: Date;
}) {
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: async () => (table === financeOnboardingStates ? [{ completedAt: asOf }] : []),
      }),
    }),
  } as unknown as VerdictParameters[0];
  const basis = {
    asOf,
    today: "2026-12-29",
    facts: {
      synced: [],
      accounts: [{ id: "checking", connected: true, includeInPlanning: true, syncCurrent: false }],
      rawAccounts: [{ id: "checking", providerItemRecordId: null, ...account }],
    },
    left: { currencyCode: "USD", source: "syncing" },
  } as unknown as VerdictParameters[2];
  return readFinanceGlanceVerdict(tx, "owner", basis);
}

it("only calls an unscheduled account syncing while its claim is live", async () => {
  const syncClaimId = "sync";
  await expect(
    waitingForBalance({ syncClaimId, syncClaimExpiresAt: new Date(asOf.getTime() + 1) }),
  ).resolves.toMatchObject({ reasonCode: "syncing", leftToSpend: null });
  await expect(waitingForBalance({ syncClaimId, syncClaimExpiresAt: asOf })).resolves.toMatchObject(
    {
      reasonCode: "stale_source",
      leftToSpend: null,
    },
  );
  await expect(waitingForBalance({ syncClaimId })).resolves.toMatchObject({
    reasonCode: "stale_source",
    leftToSpend: null,
  });
});

it("prioritizes a statement gap over sync progress when the provider omitted its message", async () => {
  await expect(
    waitingForBalance({
      syncErrorCode: "plaid_account_history_gap",
      syncClaimId: "sync",
      syncClaimExpiresAt: new Date(asOf.getTime() + 1),
    }),
  ).resolves.toMatchObject({
    reasonCode: "incomplete_history",
    reason: "Review missing statement dates in Spending",
    leftToSpend: null,
  });
});
