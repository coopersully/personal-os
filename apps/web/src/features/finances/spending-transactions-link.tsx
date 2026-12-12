import { getDefaultWorkspacePreferences } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { useWorkspacePreferences } from "../workspace-settings/preferences";
import { type SpendingPeriod, spendingPeriod, spendingToday } from "./spending-period";

const periods: readonly SpendingPeriod[] = ["today", "week", "month", "custom"];

/**
 * The ledger dates for a Spending period, the same range the Spending screen reads: the period
 * (or the saved default) anchored on today, or on `from` and `through` for a custom range.
 */
export function spendingTransactionsHref(
  params: URLSearchParams,
  defaults: { period: SpendingPeriod; weekStartsOn: "sunday" | "monday" },
  today: string,
) {
  const requested = params.get("period") as SpendingPeriod | null;
  const period = requested && periods.includes(requested) ? requested : defaults.period;
  const date = (value: string | null) =>
    value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
      ? value
      : today;
  const range = spendingPeriod(
    period,
    date(params.get("from")),
    defaults.weekStartsOn,
    date(params.get("through")),
  );
  return `/finances/transactions?${new URLSearchParams({ from: range.from, to: range.through })}`;
}

/**
 * `/finances/spending?mode=Transactions` is the Expo Spending transaction list. This renderer's
 * list is the ledger, so the link opens it on the same dates instead of the Spending summary.
 */
export function SpendingTransactionsLink() {
  const location = useLocation();
  const preferences = useWorkspacePreferences("finances");
  const calendar = useWorkspacePreferences("calendar");
  const user = useQuery({ queryKey: ["me"], queryFn: api.getMe });
  const [now] = useState(() => new Date());
  if (preferences.isError || calendar.isError || user.isError)
    return (
      <QueryFeedback
        query={preferences.isError ? preferences : calendar.isError ? calendar : user}
        title="Couldn’t open these transactions."
      />
    );
  if (!preferences.isSuccess || !calendar.isSuccess || !user.isSuccess) return null;
  const timezone = user.data.planningTimezone;
  let today: string;
  try {
    today = spendingToday(timezone, now);
  } catch {
    today = now.toISOString().slice(0, 10);
  }
  const financeDefaults = {
    ...getDefaultWorkspacePreferences("finances"),
    ...preferences.data.preferences,
  };
  const href = spendingTransactionsHref(
    new URLSearchParams(location.search),
    {
      period: (periods as readonly string[]).includes(financeDefaults.financeSpendingPeriod)
        ? (financeDefaults.financeSpendingPeriod as SpendingPeriod)
        : "week",
      weekStartsOn:
        calendar.data.preferences.weekStartsOn ??
        getDefaultWorkspacePreferences("calendar").weekStartsOn,
    },
    today,
  );
  return <Navigate replace to={href} />;
}
