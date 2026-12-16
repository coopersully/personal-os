import {
  type Database,
  financeAccounts,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import { type FinanceQuestion, idSchema } from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { receiptEligibility } from "../finance-reimbursement-eligibility.js";
import { reservedLedgerTransactions } from "./ledger-relationships.js";
import { ownerPostingDay } from "./posting-day.js";

const candidateSchema = z.object({
  transactionId: idSchema,
  allocationIds: z.array(idSchema).min(1).max(100).optional(),
  reimbursementIds: z.array(idSchema).min(1).max(100).optional(),
});

/** A person can allocate this credit only to the owner's eligible cases named
 * in the original question. Never expose the private candidate or source payload. */
export async function reimbursementAnswerContext(
  db: Pick<Database, "select">,
  userId: string,
  raw: unknown,
): Promise<FinanceQuestion["reimbursement"]> {
  const parsed = candidateSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { transactionId, allocationIds, reimbursementIds } = parsed.data;
  if (Boolean(allocationIds) === Boolean(reimbursementIds)) return undefined;
  const t = financeTransactions,
    a = financeAccounts,
    r = financeReimbursements,
    m = financeReimbursementMatches,
    l = financeTransactionAllocations;
  const [source] = await db
    .select({
      date: ownerPostingDay(userId),
      merchant: t.merchant,
      account: a.name,
      currency: sql<string | null>`coalesce(${t.currencyCode},${a.currencyCode})`,
      amount: t.amount,
      used: sql<number>`(select coalesce(sum(${m.amount}),0) from ${m} where ${m.creditTransactionId}=${t.id} and ${m.userId}=${userId})`.mapWith(
        Number,
      ),
    })
    .from(t)
    .innerJoin(a, and(eq(a.id, t.accountId), eq(a.userId, userId)))
    .where(
      and(
        eq(t.id, transactionId),
        eq(t.userId, userId),
        eq(t.pending, false),
        eq(t.direction, allocationIds ? "expense" : "income"),
      ),
    );
  if (
    !source ||
    !source.currency ||
    !/^[A-Z]{3}$/.test(source.currency) ||
    source.used >= source.amount
  )
    return undefined;
  const common = {
    description: [source.merchant, source.date.slice(0, 10), source.account]
      .join(" · ")
      .slice(0, 500),
    currencyCode: source.currency,
    availableCents: source.amount - source.used,
  };
  if (allocationIds?.length === 1) {
    if ((await reservedLedgerTransactions(db, userId, [transactionId])).size) return undefined;
    const [current] = await db
      .select({ id: l.id })
      .from(l)
      .where(
        and(
          eq(l.transactionId, transactionId),
          eq(l.userId, userId),
          eq(l.state, "active"),
          eq(l.amount, source.amount),
        ),
      );
    return current?.id === allocationIds[0]
      ? { ...common, kind: "expense", claims: [] }
      : undefined;
  }
  if (!reimbursementIds) return undefined;
  const claims = await db
    .select({
      id: r.id,
      allocationId: r.allocationId,
      revision: r.revision,
      payer: r.payer,
      merchant: t.merchant,
      date: ownerPostingDay(userId),
      account: a.name,
      remainingCents:
        sql<number>`${r.expectedAmount}-(select coalesce(sum(${m.amount}),0) from ${m} where ${m.reimbursementId}=${r.id} and ${m.userId}=${userId})`.mapWith(
          Number,
        ),
    })
    .from(r)
    .innerJoin(l, and(eq(l.userId, userId), eq(l.id, r.allocationId), eq(l.state, "active")))
    .innerJoin(t, and(eq(t.id, l.transactionId), eq(t.userId, userId)))
    .innerJoin(a, and(eq(a.id, t.accountId), eq(a.userId, userId)))
    .where(
      and(
        eq(r.userId, userId),
        inArray(r.id, reimbursementIds),
        sql`not exists (select 1 from ${m} where ${m.userId}=${userId} and ${m.reimbursementId}=${r.id} and ${m.creditTransactionId}=${transactionId})`,
        inArray(r.status, ["expected", "partially_received", "overdue", "needs_input"]),
        sql`coalesce(${t.currencyCode},${a.currencyCode})=${source.currency}`,
      ),
    )
    .orderBy(ownerPostingDay(userId), t.merchant, r.id);
  const { compatible } = await receiptEligibility(
    db,
    userId,
    claims.map((row) => row.allocationId),
    [transactionId],
  );
  return {
    ...common,
    kind: "credit",
    claims: claims
      .filter((row) => row.remainingCents > 0 && compatible(row.allocationId, transactionId))
      .map((row) => ({
        id: row.id,
        revision: row.revision,
        remainingCents: row.remainingCents,
        description: [row.merchant, row.date.slice(0, 10), row.payer, row.account]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 500),
      })),
  };
}
