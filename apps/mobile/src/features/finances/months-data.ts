import type { FinanceMonths } from "@personal-os/domain";
import {
  type FinanceMonth,
  finalDayOfMonth,
  financeMonthFinished,
  financeMonthFinishedDay,
} from "@personal-os/domain";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { getItemAsync, setItemAsync } from "../../components/device-storage";
import { useFinance, useFinanceRead } from "./data";
import { upcomingScope } from "./presentation";
import { monthNavigation } from "./spending-data";

export function useFinanceMonths(enabled = true) {
  return useFinanceRead(["months"], (api) => api.getFinanceMonths(), enabled);
}

export type MonthsView = "in" | "out" | "category" | "worth";
/** Opens Months, one of its months, or one of the pages under it. */
export function openMonths(
  params: { month?: string | undefined; view?: MonthsView; category?: string } = {},
) {
  router.push({
    pathname: "/finances/months",
    params: Object.fromEntries(Object.entries(params).filter(([, value]) => value)) as Record<
      string,
      string
    >,
  });
}

/** The Spending page for one month, or for one category of it, on the basis Months counts in. */
export function openCharges(
  view: Pick<FinanceMonths, "timezone">,
  item: Pick<FinanceMonth, "from" | "month">,
  categoryIds: (string | null)[] | null = null,
) {
  router.navigate({
    pathname: "/finances/spending",
    params: monthNavigation({
      scope: {
        from: item.from,
        through: finalDayOfMonth(item.month),
        timezone: view.timezone,
        accountIds: null,
        categoryIds,
        basis: "personal_cost",
        includePending: true,
        subtractRefunds: true,
      },
      grouping: "categories",
      includeUncategorized: true,
    }),
  });
}

const seenKey = (owner: string) => `personal-os.finance-month-seen.v1.${owner}`;
/**
 * The month that just finished, until it has been seen on this device. It is read only in the days
 * it can be news. `seen` lasts from the next launch, so what is on screen doesn't change under it.
 */
export function useMonthFinished(enabled = true) {
  const { owner, timezone } = useFinance();
  const day = Number(upcomingScope(timezone ?? "UTC").from.slice(8));
  const season = enabled && day >= financeMonthFinishedDay && day < financeMonthFinishedDay + 7;
  const { data } = useFinanceMonths(season);
  const [saved, setSaved] = useState<{ owner: string; month: string | null }>();
  useEffect(() => {
    if (!owner || !season) return;
    let current = true;
    void getItemAsync(seenKey(owner))
      .catch(() => null)
      .then((month) => {
        if (current) setSaved({ owner, month });
      });
    return () => {
      current = false;
    };
  }, [owner, season]);
  const news = season && data ? financeMonthFinished(data) : null;
  if (!owner || !news || saved?.owner !== owner || saved.month === news.month) return null;
  return {
    ...news,
    seen: () => {
      // A device that can't save it says it once more at the next launch.
      void Promise.resolve(setItemAsync(seenKey(owner), news.month)).catch(() => {});
    },
  };
}
