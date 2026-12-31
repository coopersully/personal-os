import type { financeAccounts, financeProviderItems } from "@personal-os/database";
import {
  type FinanceAccount,
  financeAccountDroppedCode,
  isFinanceExportProvider,
  projectFinanceInstitutionBranding,
} from "@personal-os/domain";

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

type SynchronizationSource = Pick<
  typeof financeAccounts.$inferSelect,
  | "lastSyncedAt"
  | "lastSyncAttemptAt"
  | "nextSyncAt"
  | "syncError"
  | "syncErrorCode"
  | "syncFailureCount"
  | "syncRecovery"
  | "syncState"
>;

const migrationBlockedSynchronization = {
  failureCode: "finance_provider_item_migration_required",
  failureCount: 1,
  lastAttemptAt: null,
  lastSuccessAt: null,
  message: "This Plaid account must be linked to an authoritative Provider Item.",
  nextRetryAt: null,
  recovery: "operator" as const,
  state: "blocked" as const,
};

/**
 * A legacy Plaid account that a current connection already replaced. Its frozen history stays
 * until the person resolves the duplicate, but it is no longer a source that must be fresh.
 */
const supersededSynchronization = {
  ...migrationBlockedSynchronization,
  failureCode: "finance_account_superseded",
  message:
    "A current connection replaced this account. Resolve the duplicate to keep or remove its history.",
};

function droppedMessage(row: Pick<typeof financeAccounts.$inferSelect, "institution" | "name">) {
  return `${row.institution} stopped sharing ${row.name}. Is it closed, or should it be reconnected?`;
}

export function synchronization(source: SynchronizationSource) {
  return {
    failureCode: source.syncErrorCode,
    failureCount: source.syncFailureCount,
    lastAttemptAt: iso(source.lastSyncAttemptAt),
    lastSuccessAt: iso(source.lastSyncedAt),
    message: source.syncError,
    nextRetryAt: source.syncFailureCount > 0 ? iso(source.nextSyncAt) : null,
    recovery: source.syncRecovery,
    state: source.syncState,
  };
}

export function effectiveSynchronization(
  source: SynchronizationSource,
  asOf: Date,
  manual = false,
) {
  const value = synchronization(source);
  if (
    !manual &&
    value.state === "current" &&
    (source.lastSyncedAt === null ||
      source.lastSyncedAt > asOf ||
      asOf.getTime() - source.lastSyncedAt.getTime() > 24 * 60 * 60 * 1_000)
  ) {
    return { ...value, state: "stale" as const };
  }
  return value;
}

export function effectiveFinanceAccountSync(
  row: typeof financeAccounts.$inferSelect,
  item: typeof financeProviderItems.$inferSelect | undefined,
  at: Date,
) {
  if (isFinanceExportProvider(row.provider))
    return {
      state: "stale" as const,
      lastSuccessAt: null,
      lastAttemptAt: null,
      nextRetryAt: null,
      recovery: null,
      failureCode: null,
      failureCount: 0,
      message: null,
    };
  const own = effectiveSynchronization(row, at, row.provider === "manual");
  if (row.provider !== "plaid") return own;
  if (
    !row.providerItemRecordId &&
    (row.syncErrorCode === "finance_account_disconnected" ||
      row.syncErrorCode === "finance_account_legacy_disconnected")
  )
    return { ...own, state: "blocked" as const };
  if (
    !item ||
    item.id !== row.providerItemRecordId ||
    item.userId !== row.userId ||
    item.provider !== "plaid" ||
    !row.providerAccountId ||
    item.providerItemId !== row.providerItemId
  )
    return migrationBlockedSynchronization;
  const parent = effectiveSynchronization(item, at);
  if (parent.state === "blocked") return parent;
  if (own.state === "blocked")
    return own.failureCode === financeAccountDroppedCode
      ? { ...own, message: droppedMessage(row), recovery: "reconnect" as const }
      : own;
  if (row.status !== "connected")
    return { ...own, state: "blocked" as const, recovery: "reconnect" as const };
  if (parent.state !== "current") return parent;
  if (own.state !== "current") return own;
  // An Item can have a newer snapshot than a particular account.
  return row.lastSyncedAt && item.lastSyncedAt && row.lastSyncedAt < item.lastSyncedAt
    ? own
    : parent;
}

export function serializeFinanceAccount(
  row: typeof financeAccounts.$inferSelect,
  item: typeof financeProviderItems.$inferSelect | undefined,
  at: Date,
  includeArtwork = false,
  superseded = false,
): FinanceAccount {
  const synchronization =
    superseded && row.provider === "plaid" && row.providerItemRecordId === null
      ? supersededSynchronization
      : effectiveFinanceAccountSync(row, item, at);
  return {
    balance: row.balance === null ? null : row.balance / 100,
    createdAt: row.createdAt.toISOString(),
    currencyCode: row.currencyCode,
    id: row.id,
    includeInPlanning: row.includeInPlanning,
    // A connection made without the bank's name was saved under the connector's.
    institution:
      row.institution === "Plaid"
        ? (item?.institutionBranding?.name ?? row.institution)
        : row.institution,
    accountMask: row.providerAccountMask,
    institutionBranding: projectFinanceInstitutionBranding(
      item?.institutionBranding,
      includeArtwork,
    ),
    kind: row.kind,
    kindSource: row.kindSource,
    lastSyncedAt: synchronization.lastSuccessAt,
    name: row.name,
    ownershipShare: row.ownershipShareBps === null ? null : row.ownershipShareBps / 10_000,
    ownershipType: row.ownershipType,
    confirmedRole: row.confirmedRole,
    parentAccountId: row.parentAccountId,
    purposeCategoryId: row.purposeCategoryId,
    notes: row.notes,
    provider: row.provider,
    providerSubtype: row.providerSubtype,
    providerType: row.providerType,
    providerConnectionId: row.providerItemRecordId ?? row.providerItemId ?? null,
    // Older CSV wallets were created as unfinished bank links. There is
    // nothing to reconnect, nor any provider refresh to promise.
    status: isFinanceExportProvider(row.provider)
      ? "manual"
      : synchronization.recovery === "reconnect"
        ? "needs_reauth"
        : row.status,
    synchronization,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Qualification requires the account and its exact provider source to agree. */
export function isFinanceAccountSourceIdentified(
  account: typeof financeAccounts.$inferSelect,
  item: typeof financeProviderItems.$inferSelect | undefined,
): boolean {
  if (isFinanceExportProvider(account.provider))
    return (
      (account.status === "manual" || account.status === "needs_reauth") &&
      !account.providerItemRecordId &&
      !account.providerAccountId &&
      !account.providerItemId &&
      !account.providerPersistentAccountId &&
      !account.encryptedCredentials
    );
  if (account.provider === "manual")
    return (
      account.status === "manual" &&
      !account.providerItemRecordId &&
      !account.providerAccountId &&
      !account.providerItemId
    );
  return (
    account.provider === "plaid" &&
    account.status === "connected" &&
    !!item &&
    item.userId === account.userId &&
    item.id === account.providerItemRecordId &&
    item.provider === "plaid" &&
    account.providerItemId === item.providerItemId
  );
}

export function isFinanceAccountSourceCurrent(
  account: typeof financeAccounts.$inferSelect,
  item: typeof financeProviderItems.$inferSelect | undefined,
  at: Date,
): boolean {
  if (!isFinanceAccountSourceIdentified(account, item)) return false;
  return effectiveFinanceAccountSync(account, item, at).state === "current";
}
