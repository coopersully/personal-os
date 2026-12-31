import {
  type Database,
  financeAccounts,
  financeCategories,
  financeTransactionCoverage,
} from "@personal-os/database";
import { type FinanceSpendingScope, financeProvenanceSchema } from "@personal-os/domain";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { AppError } from "../errors.js";
import { readScopedFinanceLedger, type ScopedFinanceLedger } from "./scoped-ledger-reader.js";
import type { SpendingEvidenceInput } from "./spending-contributions.js";

type Reader = Pick<Database, "select">;

// Use the caller's repeatable snapshot so approvals and charts cannot combine two
// revisions. Keep linked evidence outside the seed range, even on another account.
export async function loadFinanceSpendingEvidence(
  tx: Reader,
  userId: string,
  asOf: string,
  scope: FinanceSpendingScope,
  provided?: {
    accounts: (typeof financeAccounts.$inferSelect)[];
    ledger?: ScopedFinanceLedger | undefined;
    /** Only for pages that show figures. See `readScopedFinanceLedger`. */
    goneLinks?: boolean;
  },
) {
  const accounts =
    provided?.accounts ??
    (await tx.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)));
  const owned = new Set(accounts.map((row) => row.id));
  if (scope.accountIds?.some((id) => !owned.has(id)))
    throw new AppError("not_found", "The spending selection was not found.");
  const accountIds =
    scope.accountIds ?? accounts.filter((row) => row.includeInPlanning).map((row) => row.id);
  const result = provided?.ledger
    ? { state: "complete" as const, ledger: provided.ledger }
    : await readScopedFinanceLedger(
        tx,
        userId,
        { accountIds, from: scope.from, through: scope.through },
        { timezone: scope.timezone, goneLinks: provided?.goneLinks },
      );
  if (result.state !== "complete")
    throw new AppError(
      "conflict",
      result.reason === "ledger_bound_exceeded"
        ? "This selection exceeds the spending history limit. Choose a shorter period or fewer accounts."
        : "Some related ledger entries need review before spending can be reconciled.",
    );
  const { transactions, allocations, reimbursements, matches, relationships, events } =
    result.ledger;
  const coverageIntervals = accountIds.length
    ? await tx
        .select()
        .from(financeTransactionCoverage)
        .where(
          and(
            eq(financeTransactionCoverage.userId, userId),
            eq(financeTransactionCoverage.timezone, scope.timezone),
            inArray(financeTransactionCoverage.accountId, accountIds),
            lte(financeTransactionCoverage.fromDate, scope.through),
            gte(financeTransactionCoverage.throughDate, scope.from),
            lte(financeTransactionCoverage.recordedAt, new Date(asOf)),
          ),
        )
        .orderBy(financeTransactionCoverage.id)
    : [];
  // Only a split can file one part of a payment as moved, so most readings skip this.
  const [transfers] = allocations.some((row) => row.allocationOrder > 0)
    ? await tx
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(and(eq(financeCategories.userId, userId), eq(financeCategories.slug, "transfers")))
    : [];
  const eventById = new Map(events.map((row) => [row.id, row]));
  return {
    userId,
    asOf,
    accounts,
    transactions: transactions.filter(
      (row) =>
        !(
          row.pending &&
          row.providerTransactionId &&
          row.pendingTransactionId === row.providerTransactionId
        ),
    ),
    allocations,
    reimbursements,
    matches,
    coverageIntervals,
    coverage: "unknown",
    missingLinks: result.ledger.missingLinks,
    transferCategoryId: transfers?.id ?? null,
    relationships: relationships.flatMap((row) => {
      const event = eventById.get(row.economicEventId);
      const provenance = financeProvenanceSchema.safeParse(row.provenance);
      if (
        !event ||
        !provenance.success ||
        !["agent", "system", "user"].includes(provenance.data.actorType)
      )
        return [];
      return [
        {
          ...row,
          eventId: event.id,
          eventUserId: event.userId,
          createdAt: row.createdAt.toISOString(),
          provenanceValidated: true,
          provenance: { actorType: provenance.data.actorType as "agent" | "system" | "user" },
        },
      ];
    }),
  } satisfies SpendingEvidenceInput;
}
