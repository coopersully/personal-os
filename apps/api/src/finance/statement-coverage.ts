import { createHash, randomUUID } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeAccounts,
  financeCoverageHistory,
  financeProviderItems,
  financeTransactionCoverage,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  type FinanceStatementAction,
  type FinanceStatementResult,
  financeStatementActionSchema,
  isFinanceExportProvider,
} from "@personal-os/domain";
import { and, desc, eq, isNull, lt, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { isFinanceAccountSourceIdentified } from "./account-source-current.js";
import { financeSpendingLocalDate } from "./spending-local-date.js";

/** A human can certify a specific bank statement only after comparing its
 * dates, posted totals and count. No sync cursor can create this evidence. */
export function createStatementCoverageService({ db, now }: { db: Database; now: () => Date }) {
  return async (
    userId: string,
    raw: FinanceStatementAction,
    requestId: string,
  ): Promise<FinanceStatementResult> => {
    const input = financeStatementActionSchema.parse(raw);
    return db.transaction(
      async (tx) => {
        const at = now();
        const [owner] = await tx
          .select({ timezone: users.planningTimezone })
          .from(users)
          .where(eq(users.id, userId))
          .for("share");
        // Provider writes lock the Item before its ledger accounts. Revalidate
        // this unlocked hint under the same order to avoid opposing lock waits.
        const [hint] = await tx
          .select({ itemId: financeAccounts.providerItemRecordId })
          .from(financeAccounts)
          .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.id, input.accountId)));
        const [item] = hint?.itemId
          ? await tx
              .select()
              .from(financeProviderItems)
              .where(
                and(
                  eq(financeProviderItems.id, hint?.itemId),
                  eq(financeProviderItems.userId, userId),
                ),
              )
              .for("share")
          : [];
        const [account] = await tx
          .select()
          .from(financeAccounts)
          .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.id, input.accountId)))
          .for("share");
        if (!account || !owner) throw new AppError("not_found", "Account unavailable.");
        if (account.providerItemRecordId !== hint?.itemId)
          throw new AppError("conflict", "This connection changed. Open the account again.");
        const c = financeTransactionCoverage;
        const list = async (before?: string): Promise<FinanceStatementResult> => {
          const rows = await tx
            .select()
            .from(c)
            .where(
              and(
                eq(c.userId, userId),
                eq(c.accountId, account.id),
                before ? lt(c.id, before) : undefined,
                eq(c.currencyCode, "USD"),
              ),
            )
            .orderBy(desc(c.id))
            .limit(51);
          return {
            statements: rows.slice(0, 50).map((row) => ({
              accountId: account.id,
              id: row.id,
              from: row.fromDate,
              through: row.throughDate,
              timezone: row.timezone,
              currencyCode: "USD",
              evidenceRef: row.evidenceRef,
              recordedAt: row.recordedAt.toISOString(),
            })),
            preview: null,
            next: rows.length > 50 ? (rows[49]?.id ?? null) : null,
          };
        };
        if (input.action === "list") return list(input.before);
        const history = financeCoverageHistory;
        if (input.action === "revoke") {
          const [row] = await tx
            .update(history)
            .set({ invalidatedAt: at, invalidationReason: "owner_revoked" })
            .where(
              and(
                eq(history.id, input.id),
                eq(history.accountId, account.id),
                eq(history.userId, userId),
                isNull(history.invalidatedAt),
              ),
            )
            .returning({ id: history.id });
          if (row)
            await tx.insert(auditEvents).values({
              userId,
              actorId: userId,
              actorType: "user",
              action: "finance.statement_revoked",
              entityType: "finance_transaction_coverage",
              entityId: row.id,
              requestId,
            });
          return list();
        }
        if (
          input.timezone !== owner.timezone ||
          input.currencyCode !== account.currencyCode ||
          (isFinanceExportProvider(account.provider)
            ? !isFinanceAccountSourceIdentified(account, item)
            : account.status === "needs_reauth")
        )
          throw new AppError(
            "conflict",
            "Check the current account, currency and planning time zone.",
          );
        if (
          input.from > input.through ||
          input.through > financeSpendingLocalDate(at.toISOString(), owner.timezone) ||
          Date.parse(input.through) - Date.parse(input.from) >= 366 * 86400000
        )
          throw new AppError("invalid_request", "Choose up to a year of elapsed statement dates.");
        if (account.providerItemRecordId && (!item || account.provider !== item.provider))
          throw new AppError("conflict", "Reconnect this account before checking a statement.");
        // Use a fresh READ COMMITTED snapshot *after* acquiring the lock. A posting
        // either enters this digest or invalidates the newly inserted statement.
        if (input.action === "confirm")
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended('statement:' || ${account.id}::text,0))`,
          );
        const t = financeTransactions;
        const day = sql`case when ${t.transactionDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then ${t.transactionDate} else to_char(${t.transactionDate}::timestamptz at time zone ${owner.timezone},'YYYY-MM-DD') end`;
        const rows = await tx
          .select({
            id: t.id,
            date: t.transactionDate,
            amount: t.amount,
            currencyCode: t.currencyCode,
            direction: t.direction,
            providerDirection: t.providerDirection,
            providerId: t.providerTransactionId,
          })
          .from(t)
          .where(
            and(
              eq(t.userId, userId),
              eq(t.accountId, account.id),
              eq(t.pending, false),
              sql`${day} between ${input.from} and ${input.through}`,
            ),
          )
          .orderBy(t.id)
          .limit(10001);
        if (rows.length > 10000)
          throw new AppError("conflict", "Compare a shorter statement period.");
        let debitsCents = 0,
          creditsCents = 0;
        for (const row of rows) {
          const sign = row.providerDirection ?? row.direction;
          if (
            sign === "transfer" ||
            (row.currencyCode ?? account.currencyCode) !== input.currencyCode
          )
            throw new AppError(
              "conflict",
              "Review transaction directions and currency before confirming this statement.",
            );
          if (sign === "expense") debitsCents += row.amount;
          else creditsCents += row.amount;
        }
        const id = input.action === "preview" ? randomUUID() : input.id;
        const reviewRevision = createHash("sha256")
          .update(
            JSON.stringify([
              userId,
              id,
              account.id,
              account.contextualRevision.toString(),
              account.providerItemRecordId,
              account.providerAccountId,
              account.status,
              account.currencyCode,
              account.encryptedCredentials,
              item?.encryptedCredentials,
              input.from,
              input.through,
              input.evidenceRef,
              owner.timezone,
              rows,
            ]),
          )
          .digest("hex");
        if (input.action === "preview")
          return {
            statements: [],
            next: null,
            preview: { id, reviewRevision, postedCount: rows.length, debitsCents, creditsCents },
          };
        if (input.reviewRevision !== reviewRevision)
          throw new AppError("conflict", "The selected statement changed. Compare it again.");
        const [saved] = await tx
          .insert(c)
          .values({
            id,
            userId,
            accountId: account.id,
            fromDate: input.from,
            throughDate: input.through,
            timezone: owner.timezone,
            currencyCode: input.currencyCode,
            evidenceRef: input.evidenceRef,
            recordedAt: at,
          })
          .onConflictDoNothing()
          .returning({ id: c.id });
        if (saved)
          await tx.insert(auditEvents).values({
            userId,
            actorId: userId,
            actorType: "user",
            action: "finance.statement_confirmed",
            entityType: "finance_transaction_coverage",
            entityId: id,
            requestId,
          });
        else {
          const [previous] = await tx
            .select()
            .from(c)
            .where(and(eq(c.id, id), eq(c.accountId, account.id), eq(c.userId, userId)));
          if (
            !previous ||
            previous.fromDate !== input.from ||
            previous.throughDate !== input.through ||
            previous.evidenceRef !== input.evidenceRef ||
            previous.timezone !== owner.timezone ||
            previous.currencyCode !== input.currencyCode
          )
            throw new AppError(
              "conflict",
              "That statement is no longer current. Compare it again.",
            );
        }
        return list();
      },
      { isolationLevel: "read committed" },
    );
  };
}
