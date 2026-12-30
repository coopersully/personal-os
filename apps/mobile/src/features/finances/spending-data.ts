import {
  type FinanceSpendingDashboard,
  type FinanceSpendingQuery,
  getDefaultWorkspacePreferences,
} from "@personal-os/domain";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useFinance, useFinanceRead } from "./data";
import type { SpendingPeriod, WeekStart } from "./spending-math";

export function monthNavigation(request: FinanceSpendingQuery | null) {
  return {
    period: "month",
    mode: "Summary",
    ...(request ? { origin: JSON.stringify(request) } : {}),
  };
}

export { readSpendingOrigin } from "./spending-origin";
export type SpendingPreferences = {
  accountIds: string[] | null;
  grouping: FinanceSpendingQuery["grouping"];
  basis: "personal_cost" | "full_outflow";
  includePending: boolean;
  subtractRefunds: boolean;
  includeUncategorized: boolean;
  period: SpendingPeriod;
  /** The saved starting view. Bubbles is not built on iPhone, so it opens as the list. */
  view: "list" | "trends" | "rhythm";
  weekStartsOn: WeekStart;
};

/**
 * The saved Spending defaults and the account's week start. Spending waits for these instead of
 * assuming defaults, so a total is never shown on a basis the person did not choose. Saving a
 * Finance preference in Settings invalidates every `finances` read, this one included.
 */
export function useSpendingPreferences() {
  return useFinanceRead(["spending-preferences"], async (api): Promise<SpendingPreferences> => {
    const [finances, calendar] = await Promise.all([
      api.getWorkspaceSettings("finances"),
      api.getWorkspaceSettings("calendar"),
    ]);
    const saved = { ...getDefaultWorkspacePreferences("finances"), ...finances.preferences };
    return {
      accountIds: saved.spendAccountIds,
      grouping: saved.financeSpendingGrouping,
      basis: saved.financeSpendingBasis,
      includePending: saved.financeSpendingIncludePending,
      subtractRefunds: saved.financeSpendingSubtractRefunds,
      includeUncategorized: saved.financeSpendingIncludeUncategorized,
      period: saved.financeSpendingPeriod,
      view: saved.financeSpendingView === "bubbles" ? "list" : saved.financeSpendingView,
      weekStartsOn: calendar.preferences.weekStartsOn,
    };
  });
}

/**
 * The server answers an open list only for the Spending it was opened from. Once it refuses that
 * one, asking again can never work, so Spending is read again and gives the list a new one. True
 * while that answer is on its way. `revision` is the Spending the refused list was opened from.
 */
export function useSpendingAgain(refused: Error | null, revision: string | undefined) {
  const { owner } = useFinance();
  const client = useQueryClient();
  const reading = useIsFetching({ queryKey: ["finances", owner, "spending"] }) > 0;
  const [asked, setAsked] = useState<Error | null>(null);
  const waiting = !!refused && asked !== refused;
  useEffect(() => {
    // A save reads Spending together with the list, so that answer is waited for, not asked twice.
    if (!waiting || reading) return;
    const queryKey = ["finances", owner, "spending"];
    // That answer can land just before this runs. The page is then about to reopen the list from it.
    const shown = client.getQueryCache().findAll({ queryKey, type: "active" });
    const replaced = shown.every(
      ({ state }) =>
        state.status === "success" &&
        (state.data as FinanceSpendingDashboard).referenceRevision !== revision,
    );
    if (shown.length && replaced) return;
    setAsked(refused);
    void client.invalidateQueries({ queryKey });
  }, [waiting, reading, refused, revision, client, owner]);
  return waiting || (!!refused && reading);
}

/** What the total counts, written out from the preferences that produced it. */
export function spendingBasisLine(preferences: SpendingPreferences) {
  return [
    preferences.basis === "personal_cost" ? "Your share" : "Everything paid",
    `pending ${preferences.includePending ? "included" : "left out"}`,
    `refunds ${preferences.subtractRefunds ? "subtracted" : "not subtracted"}`,
    preferences.includeUncategorized ? "" : "uncategorized left out",
  ]
    .filter(Boolean)
    .join(" · ");
}
