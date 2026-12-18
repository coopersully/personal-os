import {
  type Database,
  financeBalanceSnapshots,
  financeForecastPredictions,
} from "@personal-os/database";
import { scoreFinanceForecast } from "@personal-os/domain";
import { and, asc, eq, gte, inArray, isNull, lt, lte } from "drizzle-orm";
import type { createFinanceService } from "../finance-service.js";

type SafeToSpendReader = Pick<ReturnType<typeof createFinanceService>, "getSafeToSpendBasis">;

const dayMs = 86_400_000;
const shiftDay = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);

/** A period is scored this many days after it ends, so the closing balances have arrived. */
export const financeForecastScoreAfterDays = 2;
/** Each maintenance pass scores at most this many forecasts; the rest wait for the next pass. */
const scoreBatch = 50;
/** Balance snapshots older than this are no longer needed by any check or score. */
const snapshotRetentionDays = 400;

/**
 * Records what today's Safe to spend forecast predicts and scores earlier forecasts whose
 * period has ended, from the bank's own balance snapshots. Finance maintenance runs it after a
 * completed pass; every write is idempotent, so an interrupted pass is finished by the next one.
 */
export function createFinanceForecastScoringService({
  db,
  finances,
}: {
  db: Database;
  finances: SafeToSpendReader;
}) {
  async function recordPrediction(userId: string) {
    const basis = await finances.getSafeToSpendBasis(userId);
    const verdict = basis.left.verdict;
    const none = { today: basis.today, recorded: false };
    if (!basis.forecast || !basis.horizon || verdict.state === "unknown") return none;
    const accounts = (verdict.spendingAccounts ?? []).map((account) => ({
      accountId: account.id,
      shareBps: account.shareBps,
    }));
    const currencyCode = basis.left.currencyCode;
    if (!accounts.length || !currencyCode) return none;
    const [row] = await db
      .insert(financeForecastPredictions)
      .values({
        userId,
        recordedOn: basis.today,
        untilDate: basis.horizon,
        predictedLowestCents: basis.forecast.lowestBalance,
        currencyCode,
        accounts,
      })
      .onConflictDoNothing()
      .returning({ id: financeForecastPredictions.id });
    return { today: basis.today, recorded: Boolean(row) };
  }

  async function scoreDue(userId: string, today: string, at: Date) {
    const due = await db
      .select()
      .from(financeForecastPredictions)
      .where(
        and(
          eq(financeForecastPredictions.userId, userId),
          isNull(financeForecastPredictions.scoredAt),
          lte(
            financeForecastPredictions.untilDate,
            shiftDay(today, -financeForecastScoreAfterDays),
          ),
        ),
      )
      .orderBy(asc(financeForecastPredictions.untilDate))
      .limit(scoreBatch);
    let scored = 0;
    for (const prediction of due) {
      const ids = prediction.accounts.map((account) => account.accountId);
      const snapshots = ids.length
        ? await db
            .select({
              accountId: financeBalanceSnapshots.accountId,
              balanceCents: financeBalanceSnapshots.balanceCents,
              currencyCode: financeBalanceSnapshots.currencyCode,
              observedAt: financeBalanceSnapshots.observedAt,
              observedOn: financeBalanceSnapshots.observedOn,
            })
            .from(financeBalanceSnapshots)
            .where(
              and(
                eq(financeBalanceSnapshots.userId, userId),
                inArray(financeBalanceSnapshots.accountId, ids),
                gte(financeBalanceSnapshots.observedOn, prediction.recordedOn),
                lte(financeBalanceSnapshots.observedOn, prediction.untilDate),
              ),
            )
        : [];
      const score = scoreFinanceForecast({
        ...prediction,
        snapshots: snapshots.map((row) => ({ ...row, observedAt: row.observedAt.toISOString() })),
      });
      const updated = await db
        .update(financeForecastPredictions)
        .set({ ...score, scoredAt: at })
        .where(
          and(
            eq(financeForecastPredictions.id, prediction.id),
            isNull(financeForecastPredictions.scoredAt),
          ),
        )
        .returning({ id: financeForecastPredictions.id });
      scored += updated.length;
    }
    return scored;
  }

  return {
    async recordAndScoreFinanceForecasts(userId: string, at: Date) {
      const { today, recorded } = await recordPrediction(userId);
      const scored = await scoreDue(userId, today, at);
      await db
        .delete(financeBalanceSnapshots)
        .where(
          and(
            eq(financeBalanceSnapshots.userId, userId),
            lt(financeBalanceSnapshots.observedOn, shiftDay(today, -snapshotRetentionDays)),
          ),
        );
      return { recorded, scored };
    },
  };
}
