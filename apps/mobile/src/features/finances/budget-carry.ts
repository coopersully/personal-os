import { ApiClientError } from "@personal-os/api-client";
import { useFinanceRead } from "./data";

/** Line classes whose carry lands on a category's spending room. */
const SPENDING_CLASSES = new Set(["bill", "flexible", "set_aside"]);

type Read = {
  feedbackKey?: string;
  isPending: boolean;
  isError: boolean;
  error?: unknown;
  data: unknown;
  refetch: () => Promise<{ isError: boolean }>;
};

/**
 * The money carried over into each category this month by the person's rollover settings; it
 * may have built up over several months. Category limits are keyed by category name, so carried lines are matched by the name
 * of the category they budget. Other months have no carry to show.
 */
export function useBudgetCarry(month: string | undefined) {
  const rollover = useFinanceRead(
    ["budget-rollover"],
    // A server without rollover answers 404: nothing carries over, which is not a failed read.
    (api) =>
      api.getFinanceBudgetRollover().catch((error: unknown) => {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }),
    !!month,
  );
  const current = !!month && rollover.data?.currentMonth === month;
  const lines = current
    ? (rollover.data?.carriedIntoCurrent.lines ?? []).filter(
        (line) => line.categoryId && line.cents > 0 && SPENDING_CLASSES.has(line.lineClass),
      )
    : [];
  const categories = useFinanceRead(
    ["categories"],
    (api) => api.getFinanceCategories(),
    lines.length > 0,
  );
  const names = new Map((categories.data ?? []).map((item) => [item.id, item.name]));
  const carried = new Map<string, number>();
  for (const line of lines) {
    const name = line.categoryId ? names.get(line.categoryId) : undefined;
    if (!name) continue;
    const key = name.trim().toLowerCase();
    carried.set(key, (carried.get(key) ?? 0) + line.cents);
  }
  const reads: Read[] = lines.length ? [rollover, categories] : [rollover];
  return {
    /** Dollars carried into the named category this month; zero when it reset. */
    carriedFor: (category: string) => (carried.get(category.trim().toLowerCase()) ?? 0) / 100,
    reads: month ? reads : [],
  };
}

/** One read state for a screen that cannot state remaining room without every part. */
export function combineReads<T extends Read>(main: T, others: readonly Read[]): T {
  const all = [main, ...others];
  const failed = all.find((read) => read.isError);
  return {
    ...main,
    isPending: all.some((read) => read.isPending),
    isError: !!failed,
    error: failed?.error,
    data: all.every((read) => read.data !== undefined) ? main.data : undefined,
    refetch: async () => {
      const results = await Promise.all(all.map((read) => read.refetch()));
      return { isError: results.some((result) => result.isError) };
    },
  } as T;
}

/** Remaining room with carry, rounded to cents. */
export function carriedRemaining(limit: number, carried: number, spent: number) {
  return Math.round((limit + carried - spent) * 100) / 100;
}
