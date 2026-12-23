import { type Database, financeBudgetStartPolicies } from "@personal-os/database";
import { finalDayOfMonth, financeMonthlyWorkSchema } from "@personal-os/domain";
import { desc, eq } from "drizzle-orm";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { readBudgetPlanContext } from "./budget-plan-projection.js";
import {
  readFinanceBudgetRollover,
  readFinanceRolloverSettings,
} from "./budget-rollover-service.js";

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

/** A fresh monthly assessment never rewrites a historical run or its approval scope. */
export async function readFinanceMonthlyWork(db: Database, userId: string, at: Date) {
  return db.transaction(
    async (tx) => {
      const policy = await tx.query.financeBudgetStartPolicies.findFirst({
        where: eq(financeBudgetStartPolicies.userId, userId),
        orderBy: desc(financeBudgetStartPolicies.revision),
      });
      if (!policy?.firstMonth) return null;
      const attention = await readFinanceAttentionSnapshot(db, userId, at, tx);
      const budget = await readBudgetPlanContext(tx, userId, at);
      const qualification = await createFinanceBudgetBaselineQualificationService({
        db,
        now: () => at,
      }).getQualification(userId, budget.month, tx);
      const settings = await readFinanceRolloverSettings(tx, userId);
      // The other reads are done; a failed rollover read is reported, never guessed as zero.
      const read = await readFinanceBudgetRollover({
        db,
        tx,
        userId,
        asOf: at,
        accountIds:
          qualification.state === "qualified" ? qualification.qualification.accountIds : null,
      }).catch(() => null);
      const carries =
        settings.flexible === "carry_over" ||
        settings.goals === "carry_over" ||
        settings.setAsides === "carry_over";
      const carried =
        read && !read.provisionalCarry
          ? money(read.carriedIntoCurrent.lines.reduce((sum, line) => sum + line.cents, 0))
          : null;
      const rollover = read
        ? (({ months, ...rest }) => ({ ...rest, lastClosed: months.at(-1) ?? null }))(read)
        : null;
      return financeMonthlyWorkSchema.parse({
        period: budget.month,
        enabled: policy.firstMonth <= budget.month,
        scope: { type: "window", start: `${budget.month}-01`, end: finalDayOfMonth(budget.month) },
        carryover: carries ? "by_settings" : "none",
        rollover,
        attention,
        budget,
        guidance: [
          "Continue independently qualified current-month work even when an older aggregate run is blocked. Its scope and approvals do not change.",
          "Use the current month window for discovery, plus every unresolved active-period item and exact dependency in attention. A date window alone is not the active inbox.",
          "If this month has no approved budget, reuse its existing proposal or prepare one through the existing budget tools. Use the previous approved allocations only as a template, with current income, bills and source evidence; ask one precise question for a material unknown.",
          `Rollover follows the owner's settings: flexible lines ${settings.flexible === "carry_over" ? "carry over" : "reset"}, goal lines ${settings.goals === "carry_over" ? "carry over" : "reset"}, set-asides ${settings.setAsides === "carry_over" ? "carry over" : "reset"}; other leftover goes to ${settings.leftover === "goal" ? "the chosen goal (savings if it is gone)" : "savings"}. ${carried === null ? "Carried amounts are unavailable right now; do not assume any carry." : `${carried} carried into this month's lines.`} Carried money is room on those lines only, never extra spendable cash, and nothing is borrowed from next month. Opening balances, expected resources and allocations are distinct.`,
          ...(rollover?.lastClosed?.budget && !rollover.lastClosed.revision
            ? [
                `${rollover.lastClosed.month} is not recorded as closed yet. Read get_finance_month_close and clear its blockers with the normal tools. It closes by itself once its records are proven; do not message the person about the wait.`,
              ]
            : []),
          "Present the exact saved budget version in Finance Chat for owner approval. Recheck revisions and approved rules before applying any separate financial decision.",
          "After every committed batch reread attention. Keep historical unresolved counts, current human decisions, processing and technical blockers separate; incomplete assessment is never zero work.",
        ],
      });
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
