import { type Database, financeBalanceSnapshots } from "@personal-os/database";
import { type FinanceBalanceHistory, financeBalanceHistoryDays } from "@personal-os/domain";
import { and, asc, desc, eq, gte, isNotNull } from "drizzle-orm";
import { readFinancePlanningDate } from "./posting-day.js";

/** The balances banks really reported, for drawing net worth over time. Manual accounts have none. */
export function createFinanceBalanceHistoryService({
  db,
  now = () => new Date(),
}: {
  db: Pick<Database, "select" | "selectDistinctOn">;
  now?: () => Date;
}) {
  return {
    async read(userId: string): Promise<FinanceBalanceHistory> {
      const at = now();
      const asOf = await readFinancePlanningDate(db, userId, at);
      const since = await readFinancePlanningDate(
        db,
        userId,
        new Date(at.getTime() - financeBalanceHistoryDays * 86_400_000),
      );
      const rows = await db
        .selectDistinctOn([financeBalanceSnapshots.accountId, financeBalanceSnapshots.observedOn], {
          accountId: financeBalanceSnapshots.accountId,
          date: financeBalanceSnapshots.observedOn,
          balanceCents: financeBalanceSnapshots.balanceCents,
          currencyCode: financeBalanceSnapshots.currencyCode,
        })
        .from(financeBalanceSnapshots)
        .where(
          and(
            eq(financeBalanceSnapshots.userId, userId),
            gte(financeBalanceSnapshots.observedOn, since),
            isNotNull(financeBalanceSnapshots.balanceCents),
          ),
        )
        .orderBy(
          asc(financeBalanceSnapshots.accountId),
          asc(financeBalanceSnapshots.observedOn),
          desc(financeBalanceSnapshots.observedAt),
        );
      const last = new Map<string, number>();
      const points: FinanceBalanceHistory["points"] = [];
      for (const { balanceCents, ...row } of rows) {
        if (balanceCents === null || last.get(row.accountId) === balanceCents) continue;
        last.set(row.accountId, balanceCents);
        points.push({ ...row, balanceCents });
      }
      return { asOf, points: points.sort((a, b) => a.date.localeCompare(b.date)) };
    },
  };
}
