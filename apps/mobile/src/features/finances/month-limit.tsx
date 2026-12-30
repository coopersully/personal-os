import { type FinanceBudgetStatus, financeMonthMoney } from "@personal-os/domain";
import { useEffect, useState } from "react";
import type { UndoOutcome } from "../../components/action-toast";
import { getItemAsync, setItemAsync } from "../../components/device-storage";
import { DecisionStack, decideOwn, type OwnDecision } from "../decisions/decision-stack";
import { SectionTitle } from "../tasks/page-parts";
import { writeFailure } from "./budget-write";
import { useFinance, useFinanceRead, useRefreshTransactions } from "./data";
import { betterLimit } from "./months-shapes";
import { upcomingScope } from "./presentation";

const countWords = ["No", "one", "two", "three", "four", "five", "six"];

/** One yes or no about a category's monthly limit, when real months keep passing it. */
export function MonthLimitDecision({
  name,
  categoryIds,
  values,
}: {
  name: string;
  categoryIds: readonly (string | null)[];
  /** What each averaged month spent here, in cents, oldest first. */
  values: readonly number[];
}) {
  const { api, owner, timezone, currentSession } = useFinance();
  const refresh = useRefreshTransactions();
  const month = upcomingScope(timezone ?? "UTC").from.slice(0, 7);
  const status = useFinanceRead(["budget-status", month], (api) =>
    api.getFinanceBudgetStatus(month),
  );
  const matching = (status.data ?? []).filter(
    ({ budget }) => budget.categoryId && categoryIds.includes(budget.categoryId),
  );
  // Two limits behind one row have no single amount to raise.
  const budget = matching.length === 1 ? matching[0]?.budget : undefined;
  const limit = budget ? Math.round(budget.limit * 100) : 0;
  const better = budget ? betterLimit(values, limit) : null;
  const key = budget && better ? `${budget.id}:${limit}:${better.cents}` : null;
  const store = owner && budget && `personal-os.finance-limit-kept.v1.${owner}.${budget.id}`;
  const [kept, setKept] = useState<{ store: string; key: string | null }>();
  useEffect(() => {
    if (!store) return;
    let current = true;
    void getItemAsync(store)
      .catch(() => null)
      .then((saved) => {
        if (current) setKept({ store, key: saved });
      });
    return () => {
      current = false;
    };
  }, [store]);

  if (!budget || !better || !key || !store || kept?.store !== store || kept.key === key)
    return null;
  const write = (record: FinanceBudgetStatus["budget"], cents: number) =>
    api.createFinanceBudget({
      budgetId: record.id,
      expectedBudgetUpdatedAt: record.updatedAt,
      category: record.category,
      month: record.month,
      limit: cents / 100,
      ...(record.bucketId ? { bucketId: record.bucketId } : {}),
    });
  const decision: OwnDecision = {
    key,
    workspace: "finances",
    question: `Set ${name} to ${financeMonthMoney(better.cents)}?`,
    reason: `It’s ${financeMonthMoney(limit)} now, and you’ve passed that in ${countWords[better.passed] ?? better.passed} of ${countWords[values.length] ?? values.length} months.`,
    yesLabel: `Set ${financeMonthMoney(better.cents)}`,
    noLabel: `Keep ${financeMonthMoney(limit)}`,
    decide: async (side) => {
      if (side === "no") {
        // Asked again only when the limit or the months behind it change.
        void Promise.resolve(setItemAsync(store, key)).catch(() => {});
        return { outcome: "applied", title: `Kept at ${financeMonthMoney(limit)}` };
      }
      try {
        const result = await write(budget, better.cents);
        if (!currentSession()) return { outcome: "abandoned" };
        if ("status" in result && result.status !== "applied")
          return { outcome: "refused", title: "Submitted for approval. The limit hasn’t changed." };
        await refresh();
        return {
          outcome: "applied",
          title: `${name} is now ${financeMonthMoney(better.cents)} a month`,
          undo: async (): Promise<UndoOutcome> => {
            const latest = (await api.getFinanceBudgetStatus(month)).find(
              (item) => item.budget.id === budget.id,
            )?.budget;
            if (!latest || Math.round(latest.limit * 100) !== better.cents) return "changed";
            const back = await write(latest, limit);
            await refresh();
            return "status" in back && back.status !== "applied" ? "refused" : "undone";
          },
        };
      } catch (error) {
        if (!currentSession()) return { outcome: "abandoned" };
        void refresh();
        const failure = writeFailure(error);
        return {
          outcome:
            failure === "conflict" ? "stale" : failure === "rejected" ? "denied" : "unconfirmed",
        };
      }
    },
  };
  return (
    <>
      <SectionTitle title="Decisions" />
      <DecisionStack decisions={[decision]} decide={decideOwn} current={currentSession} />
    </>
  );
}
