import { deriveFinanceOnboardingReadiness } from "@personal-os/domain";
import { type PropsWithChildren, useEffect, useRef } from "react";
import { inOwnApp } from "../../navigation/app-words";
import { useFinance, useFinanceRead, useFinanceRefresh } from "./data";
import { Copy, FinanceScreen, ReadState } from "./ui";

const preferenceKeys = ["onboarding"] as const;

/** Use the same owner-scoped read as setup. A stale failed read never enables creation. */
export function useManualCreation() {
  useFinanceRefresh(preferenceKeys);
  return useManualCreationRead();
}

/** The same answer for a list's menus, which leave refreshing on focus to their page. */
export function useManualCreationRead() {
  const query = useFinanceRead(preferenceKeys, (api) => api.getFinanceOnboarding());
  const readiness =
    query.isSuccess && !query.isPaused ? deriveFinanceOnboardingReadiness(query.data) : null;
  return {
    query,
    canAddAccount: readiness?.manualCreationVisible === true,
    canAddTransaction: readiness?.manualCreationVisible === true && readiness.workspaceAccessible,
  };
}

/** Check direct links too. Edits of existing accounts and transactions bypass this gate. */
export function ManualCreationGate({
  account,
  children,
}: PropsWithChildren<{ account?: boolean }>) {
  const { query, canAddAccount, canAddTransaction } = useManualCreation();
  const { owner } = useFinance();
  const visible = account ? canAddAccount : canAddTransaction;
  // This preference governs entry. Never discard an open draft on a background refresh failure.
  const opened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (visible) opened.current = owner;
    else if (query.isSuccess && !query.isPaused) opened.current = undefined;
  }, [visible, owner, query.isSuccess, query.isPaused]);
  const keepDraft = !!owner && opened.current === owner && (query.isError || query.isPaused);
  return (
    <ReadState query={query.isError && !keepDraft ? { ...query, data: undefined } : query}>
      {visible || keepDraft ? (
        children
      ) : (
        <FinanceScreen editor title="Manual entry">
          <Copy secondary>
            {canAddAccount
              ? `Finish setting up ${inOwnApp("finances", "your accounts", "Finances")} before adding transactions.`
              : `Manual entry is hidden in ${inOwnApp("finances", "Settings", "Finances settings")}.`}
          </Copy>
        </FinanceScreen>
      )}
    </ReadState>
  );
}
