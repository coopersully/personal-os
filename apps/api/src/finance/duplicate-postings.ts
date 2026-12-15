import {
  type Database,
  type financeAccounts,
  financeEconomicEvents,
  financeTransactionRelationships,
  type financeTransactions,
} from "@personal-os/database";
import { financeProvenanceSchema } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { latestLedgerRelationship } from "./ledger-relationships.js";
import { isRoutineRepeatMerchant } from "./possible-duplicates.js";

type Posting = typeof financeTransactions.$inferSelect;
/** One question per group of posted rows on the same owner-local day.
 * Preserve reference digits. Routine repeat merchants never count. A recurring merchant match is weaker than
 * evidence that two purchases might be the same payment. */
export async function possibleDuplicatePostings(
  tx: Pick<Database, "select">,
  userId: string,
  rows: readonly Posting[],
  accounts: readonly Pick<typeof financeAccounts.$inferSelect, "id" | "currencyCode">[],
) {
  const currencies = new Map(accounts.map((account) => [account.id, account.currencyCode]));
  const groups = new Map<string, Posting[]>();
  for (const row of rows) {
    if (
      row.userId !== userId ||
      row.pending ||
      row.direction === "transfer" ||
      isRoutineRepeatMerchant(row.merchant)
    )
      continue;
    const key = JSON.stringify([
      row.accountId,
      row.transactionDate,
      row.merchant.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase(),
      row.amount,
      row.currencyCode ?? currencies.get(row.accountId) ?? null,
      row.direction,
    ]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const repeated = [...groups.values()].filter((group) => group.length > 1);
  if (!repeated.length) return [];
  const ids = repeated.flatMap((group) => group.map((row) => row.id));
  const links = financeTransactionRelationships;
  // Read only active evidence belonging to this owner. A later correction
  // can change the relationship kind or release one of the original legs.
  const matches = await tx
    .select({
      eventId: links.economicEventId,
      transactionIds: links.transactionIds,
      provenance: links.provenance,
    })
    .from(links)
    .innerJoin(
      financeEconomicEvents,
      and(
        eq(financeEconomicEvents.id, links.economicEventId),
        eq(financeEconomicEvents.userId, links.userId),
      ),
    )
    .where(
      and(
        eq(links.userId, userId),
        eq(links.relationship, "duplicate"),
        sql`${links.transactionIds} ?| ${sql.param(ids)}::text[]`,
        latestLedgerRelationship(),
      ),
    );
  const linked = new Map<string, string>();
  for (const link of matches) {
    const provenance = financeProvenanceSchema.safeParse(link.provenance);
    if (!provenance.success || !["user", "agent", "system"].includes(provenance.data.actorType))
      continue;
    for (const id of link.transactionIds) linked.set(id, link.eventId);
  }
  return repeated.flatMap((group) => {
    // A new independent posting needs the question. Leave previously
    // linked members alone and compare one representative per linked set.
    const events = new Map<string, Posting>();
    const independent: Posting[] = [];
    for (const row of group) {
      const event = linked.get(row.id);
      if (!event) independent.push(row);
      else {
        const representative = events.get(event);
        if (!representative || row.id < representative.id) events.set(event, row);
      }
    }
    const candidates = [...independent, ...events.values()];
    return candidates.length > 1 ? [candidates] : [];
  });
}
