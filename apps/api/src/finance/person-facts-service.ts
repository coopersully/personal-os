import {
  type Database,
  financeAccounts,
  financeBalanceSnapshots,
  financeIncomeStreams,
  financePersonFacts,
  financeRecurringObligations,
  financeTransactions,
} from "@personal-os/database";
import {
  classifyFinanceSpendingAccounts,
  type FinanceMoneyFact,
  type FinancePersonFact,
  type FinancePersonFactId,
  type FinancePersonFacts,
  financeOwnedBalanceCents,
  financePersonFactIds,
  financePersonFactsSchema,
  financeProtectionHistoryDays,
  financeSetupBillAnchor,
  financeSpendingAccount,
  inferFinancePersonFacts,
  isBankInterestDeposit,
  type SetFinancePersonFactsInput,
} from "@personal-os/domain";
import { and, eq, gte, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { withConfirmedBillTerms } from "./confirmed-bill-terms.js";
import type { FinancePersonFactQuestions } from "./person-fact-questions.js";
import { ownerPostingDay, readFinancePlanningDate } from "./posting-day.js";

type Reader = Pick<Database, "select">;
export const unsupportedFinancePersonFactEvidence = "finance_inference_unsupported";
export const hasFinancePersonFactValue = (row: { evidence: string[] }) =>
  !row.evidence.includes(unsupportedFinancePersonFactEvidence);

type PersonFactRow = typeof financePersonFacts.$inferSelect;
export const isOwnerConfirmedFinancePersonFact = (row: PersonFactRow) =>
  row.source === "person" && row.recordedBy === "user" && row.recordedById === row.userId;

export async function readFinancePersonFactRows(
  reader: Reader,
  userId: string,
): Promise<PersonFactRow[]> {
  return reader.select().from(financePersonFacts).where(eq(financePersonFacts.userId, userId));
}

/**
 * The position's committed and protected inputs. Only authenticated owner values are verified;
 * agent and inferred values are qualified as `inferred_person_fact`, so each
 * still feeds spendable and upkeep completes, but budget changes treat it as unqualified.
 */
export function financePersonFactMoneyFacts(rows: readonly PersonFactRow[]): {
  committed?: FinanceMoneyFact;
  protected?: FinanceMoneyFact;
} {
  const money = (row: PersonFactRow): FinanceMoneyFact => ({
    cents: row.amountCents,
    currency: "USD",
    quality: !isOwnerConfirmedFinancePersonFact(row) ? "qualified" : "verified",
    reasons: !isOwnerConfirmedFinancePersonFact(row) ? ["inferred_person_fact"] : [],
    sources: [{ id: row.id, revision: String(row.revision) }],
  });
  const commitments = rows.find(
    (row) => row.fact === "commitments" && hasFinancePersonFactValue(row),
  );
  const protection = rows.find(
    (row) => row.fact === "protection_policy" && hasFinancePersonFactValue(row),
  );
  return {
    ...(commitments ? { committed: money(commitments) } : {}),
    ...(protection ? { protected: money(protection) } : {}),
  };
}

export function missingFinancePersonFacts(rows: readonly PersonFactRow[]): FinancePersonFactId[] {
  return financePersonFactIds.filter(
    (fact) => !rows.some((row) => row.fact === fact && hasFinancePersonFactValue(row)),
  );
}

/** `finance_person_facts.basis` holds at most this many characters. */
const maxBasisLength = 2_000;

const sameEvidence = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, index) => item === b[index]);

export function createFinancePersonFactsService({
  db,
  now,
  questions,
}: {
  db: Database;
  now: () => Date;
  questions?: Pick<FinancePersonFactQuestions, "raise" | "openQuestionIds">;
}) {
  async function lock(tx: Pick<Database, "execute">, userId: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`finance-person-fact-values:${userId}`}, 0))`,
    );
  }

  async function inferenceInput(tx: Reader, userId: string, at: Date) {
    const today = await readFinancePlanningDate(tx, userId, at);
    const incomeStreams = await tx
      .select({
        accountId: financeIncomeStreams.accountId,
        displayName: financeIncomeStreams.displayName,
        currencyCode: financeIncomeStreams.sourceCurrencyCode,
        payCalendarDays: financeIncomeStreams.payCalendarDays,
        status: financeIncomeStreams.status,
        cadence: financeIncomeStreams.cadence,
        nextExpectedDate: financeIncomeStreams.nextExpectedDate,
      })
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, userId));
    const bills = await tx
      .select({
        id: financeRecurringObligations.id,
        revision: financeRecurringObligations.revision,
        scheduleCarry: financeRecurringObligations.scheduleCarry,
        accountId: financeRecurringObligations.accountId,
        anchorTransactionId: financeRecurringObligations.anchorTransactionId,
        lastObservedDate: financeRecurringObligations.lastObservedDate,
        anchorDate: ownerPostingDay(userId),
        dueAnchorDate: financeRecurringObligations.dueAnchorDate,
        currencyCode: financeRecurringObligations.sourceCurrencyCode,
        displayName: financeRecurringObligations.displayName,
        kind: financeRecurringObligations.kind,
        status: financeRecurringObligations.status,
        cadence: financeRecurringObligations.cadence,
        expectedAmount: financeRecurringObligations.expectedAmount,
        nextExpectedDate: financeRecurringObligations.nextExpectedDate,
      })
      .from(financeRecurringObligations)
      .leftJoin(
        financeTransactions,
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.accountId, financeRecurringObligations.accountId),
          eq(financeTransactions.id, financeRecurringObligations.anchorTransactionId),
        ),
      )
      .where(eq(financeRecurringObligations.userId, userId));
    const obligations = await withConfirmedBillTerms(tx, userId, bills, today);
    const accounts = await tx
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.userId, userId));
    const split = classifyFinanceSpendingAccounts(accounts.map(financeSpendingAccount));
    const spendingIds = new Set(split.spendingIds);
    const reserveIds = new Set(split.reserveIds);
    const accountsById = new Map(accounts.map((account) => [account.id, account]));
    const usableIncome = incomeStreams.filter((row) => {
      const account = row.accountId ? accountsById.get(row.accountId) : null;
      const currency = row.currencyCode ?? account?.currencyCode;
      return (
        account &&
        !isBankInterestDeposit(row.displayName) &&
        (spendingIds.has(account.id) || reserveIds.has(account.id)) &&
        currency?.toUpperCase() === "USD" &&
        account.currencyCode?.toUpperCase() === "USD" &&
        (account.status === "connected" ||
          (account.provider === "manual" && account.status === "manual")) &&
        account.ownershipType !== "unknown" &&
        (account.ownershipShareBps ?? 0) > 0
      );
    });
    // Pay into a spending account sets the payday. When none does, pay into savings does.
    const spendingIncome = usableIncome.filter(
      (row) =>
        row.accountId &&
        spendingIds.has(row.accountId) &&
        row.status === "active" &&
        row.cadence !== "irregular" &&
        row.nextExpectedDate !== null,
    );
    const eligibleIncome = spendingIncome.length ? spendingIncome : usableIncome;
    const normalizedObligations = obligations.map((row) => ({
      ...row,
      expectedAmountCents: row.expectedAmount,
      datesBetween: row.confirmed?.datesBetween,
      anchorDate:
        financeSetupBillAnchor(row.nextExpectedDate, row.cadence, row.dueAnchorDate) ??
        (row.anchorTransactionId ? (row.anchorDate ?? row.lastObservedDate) : null),
      currencyCode:
        (
          row.confirmed?.currencyCode ??
          row.currencyCode ??
          (row.accountId ? accountsById.get(row.accountId)?.currencyCode : null)
        )?.toUpperCase() ?? null,
    }));
    const shareById = new Map(
      accounts.map((account) => [
        account.id,
        account.ownershipType === "unknown" ? null : account.ownershipShareBps,
      ]),
    );
    const from = new Date(
      Date.parse(`${today}T00:00:00Z`) - (financeProtectionHistoryDays - 1) * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    const snapshots = await tx
      .select({
        accountId: financeBalanceSnapshots.accountId,
        date: financeBalanceSnapshots.observedOn,
        observedAt: financeBalanceSnapshots.observedAt,
        balanceCents: financeBalanceSnapshots.balanceCents,
        currencyCode: financeBalanceSnapshots.currencyCode,
      })
      .from(financeBalanceSnapshots)
      .where(
        and(
          eq(financeBalanceSnapshots.userId, userId),
          gte(financeBalanceSnapshots.observedOn, from),
        ),
      );
    // The last observation of each planning day closes it.
    const closing = new Map<
      string,
      { accountId: string; date: string; at: number; cents: number }
    >();
    for (const row of snapshots) {
      if (!spendingIds.has(row.accountId)) continue;
      // The floor is a USD amount: a foreign or unlabeled balance cannot be summed into it.
      if (row.currencyCode?.toUpperCase() !== "USD") continue;
      const cents = financeOwnedBalanceCents(
        row.balanceCents,
        shareById.get(row.accountId) ?? null,
      );
      if (cents === null) continue;
      const key = `${row.accountId}:${row.date}`;
      const at = row.observedAt.getTime();
      const current = closing.get(key);
      if (!current || current.at < at)
        closing.set(key, { accountId: row.accountId, date: row.date, at, cents });
    }
    return {
      today,
      incomeStreams: eligibleIncome,
      obligations: normalizedObligations,
      spendingBalances: [...closing.values()].map(({ accountId, date, cents }) => ({
        accountId,
        date,
        balanceCents: cents,
      })),
    };
  }

  async function view(
    userId: string,
    rows: readonly PersonFactRow[],
    tx?: Parameters<FinancePersonFactQuestions["openQuestionIds"]>[1],
  ): Promise<FinancePersonFacts> {
    const open = questions ? await questions.openQuestionIds(userId, tx) : {};
    const facts: FinancePersonFact[] = financePersonFactIds.map((fact) => {
      const row = rows.find((item) => item.fact === fact);
      if (!row || !hasFinancePersonFactValue(row))
        return {
          fact,
          revision: row?.revision ?? null,
          state: "missing",
          amountCents: null,
          source: null,
          basis: null,
          evidence: [],
          recordedBy: null,
          statedAt: null,
          updatedAt: null,
          questionId: open[fact] ?? null,
        };
      return {
        fact,
        revision: row.revision,
        state: !isOwnerConfirmedFinancePersonFact(row) ? "inferred" : "set",
        amountCents: row.amountCents,
        source:
          row.source === "person" && !isOwnerConfirmedFinancePersonFact(row) ? "agent" : row.source,
        basis: row.basis,
        evidence: row.evidence,
        recordedBy: row.recordedBy,
        statedAt: row.statedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
        questionId: open[fact] ?? null,
      };
    });
    return financePersonFactsSchema.parse({
      facts,
      missing: facts.filter((fact) => fact.state === "missing").map((fact) => fact.fact),
      inferred: facts.filter((fact) => fact.state === "inferred").map((fact) => fact.fact),
    });
  }

  return {
    /**
     * Fill every fact no person or agent has set with nohmi's default, and refresh earlier
     * defaults. Values the person or an agent set are never touched. Returns the facts still
     * missing (none after a successful inference) and those that are only inferred.
     */
    async inferMissing(
      userId: string,
    ): Promise<{ missing: FinancePersonFactId[]; inferred: FinancePersonFactId[] }> {
      const at = now();
      const rows = await db.transaction(async (tx) => {
        await lock(tx, userId);
        const existing = await readFinancePersonFactRows(tx, userId);
        if (
          existing.length === financePersonFactIds.length &&
          existing.every((row) => row.source !== "inferred")
        )
          return existing;
        const inferred = inferFinancePersonFacts(await inferenceInput(tx, userId, at));
        for (const fact of financePersonFactIds) {
          const row = existing.find((item) => item.fact === fact);
          const next = inferred[fact];
          if (!next) {
            if (row?.source === "inferred" && hasFinancePersonFactValue(row))
              await tx
                .update(financePersonFacts)
                .set({
                  evidence: [unsupportedFinancePersonFactEvidence],
                  revision: sql`${financePersonFacts.revision} + 1`,
                  updatedAt: at,
                })
                .where(eq(financePersonFacts.id, row.id));
            continue;
          }
          if (!row) {
            await tx.insert(financePersonFacts).values({
              amountCents: next.amountCents,
              basis: next.basis,
              createdAt: at,
              evidence: next.evidence,
              fact,
              recordedBy: "system",
              recordedById: "finance_inference",
              source: "inferred",
              updatedAt: at,
              userId,
            });
          } else if (
            row.source === "inferred" &&
            (row.amountCents !== next.amountCents ||
              !hasFinancePersonFactValue(row) ||
              row.basis !== next.basis ||
              !sameEvidence(row.evidence, next.evidence))
          ) {
            await tx
              .update(financePersonFacts)
              .set({
                amountCents: next.amountCents,
                basis: next.basis,
                evidence: next.evidence,
                revision: sql`${financePersonFacts.revision} + 1`,
                updatedAt: at,
              })
              .where(and(eq(financePersonFacts.userId, userId), eq(financePersonFacts.id, row.id)));
          }
        }
        return readFinancePersonFactRows(tx, userId);
      });
      return {
        missing: missingFinancePersonFacts(rows),
        inferred: financePersonFactIds.filter((fact) =>
          rows.some(
            (row) =>
              row.fact === fact &&
              !isOwnerConfirmedFinancePersonFact(row) &&
              hasFinancePersonFactValue(row),
          ),
        ),
      };
    },

    async read(userId: string): Promise<FinancePersonFacts> {
      return view(userId, await readFinancePersonFactRows(db, userId));
    },

    /**
     * Owner writes confirm facts. Agent writes remain estimates and cannot replace owner facts.
     */
    async set(
      principal: Principal,
      input: SetFinancePersonFactsInput,
    ): Promise<FinancePersonFacts> {
      const at = now();
      const userId = principal.userId;
      for (const item of input.facts) {
        if (item.statedByPerson)
          throw new AppError(
            "invalid_request",
            "Person attribution requires the authenticated owner's confirmation.",
          );
        if (principal.actorType === "agent" && !item.basis)
          throw new AppError("invalid_request", "Give a basis for an agent estimate.");
      }
      return db.transaction(async (tx) => {
        await lock(tx, userId);
        const existing = await readFinancePersonFactRows(tx, userId);
        for (const item of input.facts) {
          const row = existing.find((row) => row.fact === item.fact);
          if ((row?.revision ?? null) !== item.expectedRevision)
            throw new AppError("conflict", "Finance fact changed. Read it again before updating.");
          if (principal.actorType === "agent" && row?.source === "person")
            throw new AppError(
              "forbidden",
              "An agent cannot overwrite an owner-confirmed Finance fact.",
            );
        }
        for (const item of input.facts) {
          const source: "person" | "agent" = principal.actorType === "user" ? "person" : "agent";
          const basis = item.basis
            ? [...item.basis].slice(0, maxBasisLength).join("")
            : "Set by you in nohmi.";
          const values = {
            amountCents: item.amountCents,
            basis,
            evidence: [] as string[],
            recordedBy: principal.actorType,
            recordedById: principal.actorId,
            source,
            statedAt: null,
            updatedAt: at,
          };
          await tx
            .insert(financePersonFacts)
            .values({ ...values, createdAt: at, fact: item.fact, userId })
            .onConflictDoUpdate({
              target: [financePersonFacts.userId, financePersonFacts.fact],
              set: { ...values, revision: sql`${financePersonFacts.revision} + 1` },
            });
        }
        const rows = await readFinancePersonFactRows(tx, userId);
        if (questions) await questions.raise(userId, missingFinancePersonFacts(rows), tx);
        return view(userId, rows, tx);
      });
    },
  };
}

export type FinancePersonFactsService = ReturnType<typeof createFinancePersonFactsService>;
