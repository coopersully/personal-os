import { financeMonthSpendingQuery } from "@personal-os/api-client";
import type { FinanceSpendingScope } from "@personal-os/domain";
import { type InvalidateQueryFilters, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { AppState } from "react-native";
import { useAuth } from "../auth/context";
import { upcomingScope } from "./presentation";

export function useFinance() {
  const { session, state } = useAuth();
  // An Undo can outlive the screen that saved. Logout and reauthentication advance the epoch.
  const epoch = session.epoch();
  return {
    api: session.api(),
    owner: state.user?.id,
    timezone: state.user?.planningTimezone,
    currentSession: () => Boolean(state.user?.id) && session.epoch() === epoch,
  };
}
export function useFinanceRead<T>(
  key: readonly unknown[],
  read: (api: ReturnType<typeof useFinance>["api"]) => Promise<T>,
  enabled = true,
) {
  const { api, owner } = useFinance();
  const queryKey = ["finances", owner, ...key];
  const query = useQuery({
    queryKey,
    meta: { scopedReadFeedback: true },
    queryFn: () => read(api),
    staleTime: 30_000,
    enabled: Boolean(owner) && enabled,
  });
  return { ...query, feedbackKey: JSON.stringify(queryKey) };
}
/**
 * This month's spending on the fixed basis Overview and Budget state beside their figures: your
 * share, pending included, refunds subtracted. The Spending screen applies the saved preferences.
 * The request is shared with the web Overview so both clients report the same figure.
 */
export function useMonthSpending() {
  const { timezone } = useFinance();
  const request = timezone ? financeMonthSpendingQuery(timezone) : null;
  const scope: FinanceSpendingScope | null = request?.scope ?? null;
  const query = useFinanceRead(
    ["spending", scope],
    (api) => {
      if (!request) throw new Error("Your account timezone is unavailable.");
      return api.getFinanceSpending(request);
    },
    !!request,
  );
  return { ...query, scope, request, configurationMissing: !timezone };
}

export function useUpcoming() {
  const { timezone } = useFinance();
  const scope = timezone ? upcomingScope(timezone) : null;
  const query = useFinanceRead(
    ["upcoming", scope],
    (api) => {
      if (!scope) throw new Error("Your account timezone is unavailable.");
      return api.listFinanceRecurringOccurrences(scope);
    },
    !!scope,
  );
  return { ...query, configurationMissing: !timezone };
}

/**
 * After a transaction changes. The review it settles also waits in the decisions and in Today's
 * count, and answering it there would only report a conflict.
 */
export function useRefreshTransactions() {
  const { owner } = useFinance();
  const client = useQueryClient();
  return (only: Pick<InvalidateQueryFilters, "predicate"> = {}) => {
    for (const root of ["decisions", "today"])
      void client.invalidateQueries({ queryKey: [root, owner] });
    return client.invalidateQueries({ queryKey: ["finances", owner], ...only });
  };
}

/** After a money goal changes. Tasks shows the same goals beside the ones they support. */
export function useRefreshFinanceGoals() {
  const { owner } = useFinance();
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["tasks", "money-goals"] });
    return client.invalidateQueries({ queryKey: ["finances", owner] });
  };
}

/** Native tabs remain mounted; revalidate their owner-scoped records on return. */
export function useFinanceRefresh(keys: readonly string[]) {
  const { owner } = useFinance();
  const client = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      const refresh = () => {
        for (const key of keys)
          void client.refetchQueries({
            queryKey: ["finances", owner, key],
            type: "active",
            stale: true,
          });
      };
      refresh();
      const listener = AppState.addEventListener("change", (state) => {
        if (state === "active") refresh();
      });
      return () => listener.remove();
    }, [client, owner, keys]),
  );
}
