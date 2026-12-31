import {
  type Database,
  financeAccounts,
  financeEconomicEvents,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
  users,
} from "@personal-os/database";
import { financeProvenanceSchema } from "@personal-os/domain";
import { and, desc, eq, gt, gte, inArray, lte, or, sql } from "drizzle-orm";
import { sha256 } from "../digest.js";
import { AppError } from "../errors.js";
import { paymentCategories } from "./card-payment.js";
import { financePostingDay } from "./posting-day.js";

/** Same per-source ceiling as cashflow; reaching it never certifies completeness. */
export const financeScopedLedgerReadLimit = 1000;
type Scope = { from: string; through: string; accountIds: string[] };
export type ScopedFinanceLedger = {
  userId: string;
  scope: Scope;
  timezone: string | null;
  revision: string;
  /** A link names a transaction that is gone, and the caller chose to read past it. */
  missingLinks?: boolean;
  accounts: (typeof financeAccounts.$inferSelect)[];
  transactions: (typeof financeTransactions.$inferSelect)[];
  allocations: (typeof financeTransactionAllocations.$inferSelect)[];
  reimbursements: (typeof financeReimbursements.$inferSelect)[];
  matches: (typeof financeReimbursementMatches.$inferSelect)[];
  relationships: (typeof financeTransactionRelationships.$inferSelect)[];
  events: (typeof financeEconomicEvents.$inferSelect)[];
};
type Unavailable = {
  state: "unavailable";
  reason: "ledger_bound_exceeded" | "ledger_evidence_incomplete";
};
// Stay below the PostgreSQL extended protocol parameter limit even when every row
// supplies both a pending and posted identity plus a transfer group.
const spendingLedgerReadLimit = 10_000;
const unavailable = (reason: Unavailable["reason"]): Unavailable => ({
  state: "unavailable",
  reason,
});
const ids = <T extends { id: string }>(rows: T[]) => rows.map((row) => row.id);
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/** Internal snapshot input, never a public evidence/admission capability. */
export function requireScopedLedgerScope(
  ledger: ScopedFinanceLedger,
  userId: string,
  scope: Scope,
) {
  if (
    ledger.userId !== userId ||
    ledger.scope.from !== scope.from ||
    ledger.scope.through !== scope.through ||
    JSON.stringify(ledger.scope.accountIds) !==
      JSON.stringify([...new Set(scope.accountIds)].sort())
  )
    throw new AppError("conflict", "The private ledger snapshot does not match this read scope.");
}

/** Load period/account seeds and their complete recognition dependency closure in the
 * caller transaction. Relationships, replacements and reimbursements may cross either
 * boundary. Bounded rows are never silently truncated into a complete snapshot. */
export async function readScopedFinanceLedger(
  tx: Pick<Database, "select">,
  userId: string,
  requested: Scope,
  /** `goneLinks` lets a page that only shows figures read past a link to a transaction the bank
   * or an old account took away. Nothing that approves or saves a figure may set it. */
  spending?: { timezone: string; goneLinks?: boolean | undefined },
): Promise<{ state: "complete"; ledger: ScopedFinanceLedger } | Unavailable> {
  const limit = spending ? spendingLedgerReadLimit : financeScopedLedgerReadLimit;
  const scope = { ...requested, accountIds: [...new Set(requested.accountIds)].sort() };
  const ledger: ScopedFinanceLedger = {
    userId,
    scope,
    timezone: null,
    revision: "",
    accounts: [],
    transactions: [],
    allocations: [],
    reimbursements: [],
    matches: [],
    relationships: [],
    events: [],
  };
  const collections = [
    "accounts",
    "transactions",
    "allocations",
    "reimbursements",
    "matches",
    "relationships",
    "events",
  ] as const;
  const complete = () => {
    ledger.revision = sha256(
      JSON.stringify(
        {
          userId,
          scope,
          timezone: ledger.timezone,
          ...Object.fromEntries(
            collections.map((key) => [
              key,
              ledger[key].toSorted((a, b) => a.id.localeCompare(b.id)),
            ]),
          ),
        },
        (_key, value) => (typeof value === "bigint" ? value.toString() : value),
      ),
    );
    return { state: "complete" as const, ledger };
  };
  if (!scope.accountIds.length) return complete();
  const [owner] = await tx
    .select({ planningTimezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!owner) return unavailable("ledger_evidence_incomplete");
  ledger.timezone = spending?.timezone ?? owner.planningTimezone;
  const postingDay = financePostingDay(ledger.timezone);
  for (;;) {
    const cursor = ledger.transactions.at(-1)?.id;
    const page = await tx
      .select()
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          inArray(financeTransactions.accountId, scope.accountIds),
          cursor ? gt(financeTransactions.id, cursor) : undefined,
          gte(postingDay, scope.from),
          lte(postingDay, scope.through),
        ),
      )
      .orderBy(financeTransactions.id)
      .limit(financeScopedLedgerReadLimit);
    ledger.transactions.push(...page);
    if (ledger.transactions.length > limit) return unavailable("ledger_bound_exceeded");
    if (page.length < financeScopedLedgerReadLimit) break;
  }
  // A funding debit needs the other card's receipt even when the chart
  // excludes that account. Include competing funding debits spanning either
  // side of the five-day receipt window before resolving unique matches.
  const payments = ledger.transactions.filter(
    (row) =>
      !row.pending &&
      row.direction !== "income" &&
      row.providerCategoryDetailed === "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
  );
  if (payments.length) {
    // Full-history balance reads already use the four-digit year limits.
    // Expanded ISO years (e.g. +010000) sort before ordinary posting days.
    const bound = (date: string, days: number) => {
      const shifted = Date.parse(date) + days * 86400000;
      return new Date(
        Math.max(Date.parse("0001-01-01"), Math.min(shifted, Date.parse("9999-12-31"))),
      )
        .toISOString()
        .slice(0, 10);
    };
    const possible = await tx
      .select()
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.pending, false),
          inArray(financeTransactions.amount, [...new Set(payments.map((item) => item.amount))]),
          gte(postingDay, bound(scope.from, -10)),
          lte(postingDay, bound(scope.through, 10)),
          or(
            eq(financeTransactions.providerCategoryDetailed, "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"),
            inArray(financeTransactions.category, [...paymentCategories]),
          ),
        ),
      )
      .limit(limit + 1);
    if (possible.length > limit) return unavailable("ledger_bound_exceeded");
    ledger.transactions = [
      ...new Map([...ledger.transactions, ...possible].map((item) => [item.id, item])).values(),
    ];
    if (ledger.transactions.length > limit) return unavailable("ledger_bound_exceeded");
  }
  const requiredTransactions = new Set(ids(ledger.transactions));
  const requiredAllocations = new Set<string>();
  const requiredReimbursements = new Set<string>();
  const add = (target: Set<string>, values: string[]) => {
    for (const value of values) {
      target.add(value);
      if (target.size > limit) return false;
    }
    return true;
  };
  let previous = "";
  for (let round = 0; round <= limit; round++) {
    if (requiredTransactions.size) {
      const providerIds = ledger.transactions.flatMap((row) =>
        [row.providerTransactionId, row.pendingTransactionId].filter((id): id is string => !!id),
      );
      const groups = ledger.transactions.flatMap((row) =>
        row.transferGroupId ? [row.transferGroupId] : [],
      );
      ledger.transactions = await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            or(
              inArray(financeTransactions.id, [...requiredTransactions]),
              ...(providerIds.length
                ? [
                    inArray(financeTransactions.providerTransactionId, providerIds),
                    inArray(financeTransactions.pendingTransactionId, providerIds),
                  ]
                : []),
              ...(groups.length ? [inArray(financeTransactions.transferGroupId, groups)] : []),
            ),
          ),
        )
        .limit(limit + 1);
      if (ledger.transactions.length > limit) return unavailable("ledger_bound_exceeded");
      if (!add(requiredTransactions, ids(ledger.transactions)))
        return unavailable("ledger_bound_exceeded");
    }
    const currentIds = ids(ledger.transactions);
    ledger.allocations =
      currentIds.length || requiredAllocations.size
        ? await tx
            .select()
            .from(financeTransactionAllocations)
            .where(
              and(
                eq(financeTransactionAllocations.userId, userId),
                or(
                  ...(currentIds.length
                    ? [inArray(financeTransactionAllocations.transactionId, currentIds)]
                    : []),
                  ...(requiredAllocations.size
                    ? [inArray(financeTransactionAllocations.id, [...requiredAllocations])]
                    : []),
                ),
              ),
            )
            .limit(limit + 1)
        : [];
    if (ledger.allocations.length > limit) return unavailable("ledger_bound_exceeded");
    const allocationIds = ids(ledger.allocations);
    ledger.reimbursements =
      allocationIds.length || requiredReimbursements.size
        ? await tx
            .select()
            .from(financeReimbursements)
            .where(
              and(
                eq(financeReimbursements.userId, userId),
                or(
                  ...(allocationIds.length
                    ? [inArray(financeReimbursements.allocationId, allocationIds)]
                    : []),
                  ...(requiredReimbursements.size
                    ? [inArray(financeReimbursements.id, [...requiredReimbursements])]
                    : []),
                ),
              ),
            )
            .limit(limit + 1)
        : [];
    if (ledger.reimbursements.length > limit) return unavailable("ledger_bound_exceeded");
    const reimbursementIds = ids(ledger.reimbursements);
    ledger.matches =
      currentIds.length || reimbursementIds.length
        ? await tx
            .select()
            .from(financeReimbursementMatches)
            .where(
              and(
                eq(financeReimbursementMatches.userId, userId),
                or(
                  ...(currentIds.length
                    ? [inArray(financeReimbursementMatches.creditTransactionId, currentIds)]
                    : []),
                  ...(reimbursementIds.length
                    ? [inArray(financeReimbursementMatches.reimbursementId, reimbursementIds)]
                    : []),
                ),
              ),
            )
            .limit(limit + 1)
        : [];
    if (ledger.matches.length > limit) return unavailable("ledger_bound_exceeded");
    // Discover distinct event identities through history, then load just their current
    // versions. Otherwise an old pointer could hide a malformed superseding record,
    // or 1,001 revisions of one event could incorrectly exhaust the current row bound.
    const touchedEvents = currentIds.length
      ? await tx
          .select({ id: financeTransactionRelationships.economicEventId })
          .from(financeTransactionRelationships)
          .where(
            and(
              eq(financeTransactionRelationships.userId, userId),
              sql`${financeTransactionRelationships.transactionIds} ?| ARRAY[${sql.join(
                currentIds.map((id) => sql`${id}`),
                sql`, `,
              )}]::text[]`,
            ),
          )
          .groupBy(financeTransactionRelationships.economicEventId)
          .limit(limit + 1)
      : [];
    if (touchedEvents.length > limit) return unavailable("ledger_bound_exceeded");
    ledger.relationships = touchedEvents.length
      ? await tx
          .select()
          .from(financeTransactionRelationships)
          .where(
            and(
              eq(financeTransactionRelationships.userId, userId),
              sql`not exists (select 1 from ${financeTransactionRelationships} newer where newer.user_id=${financeTransactionRelationships.userId} and newer.economic_event_id=${financeTransactionRelationships.economicEventId} and (newer.created_at,newer.id)>(${financeTransactionRelationships.createdAt},${financeTransactionRelationships.id}))`,
              inArray(
                financeTransactionRelationships.economicEventId,
                touchedEvents.map((row) => row.id),
              ),
            ),
          )
          .orderBy(
            financeTransactionRelationships.economicEventId,
            desc(financeTransactionRelationships.createdAt),
            desc(financeTransactionRelationships.id),
          )
          .limit(limit + 1)
      : [];
    if (ledger.relationships.length > limit) return unavailable("ledger_bound_exceeded");
    const nextEvents = [...new Set(ledger.relationships.map((row) => row.economicEventId))];
    ledger.events = nextEvents.length
      ? await tx
          .select()
          .from(financeEconomicEvents)
          .where(
            and(
              eq(financeEconomicEvents.userId, userId),
              inArray(financeEconomicEvents.id, nextEvents),
            ),
          )
          .limit(limit + 1)
      : [];
    if (ledger.events.length > limit) return unavailable("ledger_bound_exceeded");
    for (const row of ledger.relationships) {
      const provenance = financeProvenanceSchema.safeParse(row.provenance);
      if (
        !Array.isArray(row.transactionIds) ||
        row.transactionIds.some((id) => typeof id !== "string" || !uuid.test(id)) ||
        !provenance.success ||
        !["agent", "user", "system"].includes(provenance.data.actorType)
      )
        return unavailable("ledger_evidence_incomplete");
      if (!add(requiredTransactions, row.transactionIds))
        return unavailable("ledger_bound_exceeded");
    }
    if (
      !add(
        requiredTransactions,
        ledger.allocations.map((row) => row.transactionId),
      ) ||
      !add(
        requiredTransactions,
        ledger.matches.map((row) => row.creditTransactionId),
      ) ||
      !add(
        requiredAllocations,
        ledger.reimbursements.map((row) => row.allocationId),
      ) ||
      !add(
        requiredReimbursements,
        ledger.matches.map((row) => row.reimbursementId),
      )
    )
      return unavailable("ledger_bound_exceeded");
    // Include IDs and all discovered edge classes: equal row counts alone cannot prove closure.
    const signature = JSON.stringify([
      [...requiredTransactions].sort(),
      [...requiredAllocations].sort(),
      [...requiredReimbursements].sort(),
      ids(ledger.transactions).sort(),
      ids(ledger.allocations).sort(),
      ids(ledger.reimbursements).sort(),
      ids(ledger.matches).sort(),
      ids(ledger.relationships).sort(),
      ids(ledger.events).sort(),
    ]);
    if (signature === previous) {
      const present = new Set(currentIds);
      const presentAllocations = new Set(allocationIds);
      const presentReimbursements = new Set(reimbursementIds);
      const gone = [...requiredTransactions].filter((id) => !present.has(id));
      // Without its parts a split has no amounts, so only the other links can be read past.
      const readable = new Set(
        spending?.goneLinks
          ? ledger.relationships.flatMap((row) =>
              row.relationship === "split" ? [] : row.transactionIds,
            )
          : [],
      );
      const split = new Set(
        ledger.relationships.flatMap((row) =>
          row.relationship === "split" ? row.transactionIds : [],
        ),
      );
      if (
        gone.some((id) => !readable.has(id) || split.has(id)) ||
        [...requiredAllocations].some((id) => !presentAllocations.has(id)) ||
        [...requiredReimbursements].some((id) => !presentReimbursements.has(id)) ||
        nextEvents.some((id) => !ledger.events.some((row) => row.id === id))
      )
        return unavailable("ledger_evidence_incomplete");
      if (gone.length) ledger.missingLinks = true;
      const accountIds = [
        ...new Set([...scope.accountIds, ...ledger.transactions.map((row) => row.accountId)]),
      ];
      ledger.accounts = await tx
        .select()
        .from(financeAccounts)
        .where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, accountIds)))
        .limit(limit + 1);
      if (ledger.accounts.length > limit) return unavailable("ledger_bound_exceeded");
      if (accountIds.some((id) => !ledger.accounts.some((row) => row.id === id)))
        return unavailable("ledger_evidence_incomplete");
      return complete();
    }
    previous = signature;
  }
  return unavailable("ledger_bound_exceeded");
}
