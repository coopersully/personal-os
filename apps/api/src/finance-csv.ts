import { createHash } from "node:crypto";
import { type Database, financeAccounts, financeTransactions, users } from "@personal-os/database";
import {
  type FinanceCsvImportInput,
  financeCsvIdentity,
  previewFinanceCsv,
} from "@personal-os/domain";
import { and, eq, gte, lte } from "drizzle-orm";
import { AppError } from "./errors.js";
import { financePostingDay } from "./finance/posting-day.js";
import { localPostingDates } from "./finance/spending-local-date.js";

export type { ImportedFinanceRecord } from "@personal-os/domain";

export function parseFinanceCsv(
  provider: "paypal" | "venmo" | "zelle",
  csv: string,
  currency: string | null = null,
) {
  const preview = previewFinanceCsv(provider, csv, currency);
  if ("problem" in preview) throw new AppError("invalid_request", preview.problem);
  return preview.rows;
}

// Serialize imports for a destination, including missing transaction IDs. Preserve the
// largest observed multiplicity of indistinguishable rows across overlapping exports.
export async function prepareFinanceImport(
  tx: Pick<Database, "select">,
  userId: string,
  input: FinanceCsvImportInput,
  lock: boolean,
) {
  const query = tx
    .select({ destination: financeAccounts, timezone: users.planningTimezone })
    .from(financeAccounts)
    .innerJoin(users, eq(financeAccounts.userId, users.id))
    .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.id, input.accountId)))
    .limit(1);
  const [scope] = await (lock ? query.for("update", { of: financeAccounts }) : query);
  if (!scope) throw new AppError("not_found", "The financial account was not found.");
  const { destination, timezone } = scope;
  if (destination.provider !== input.provider)
    throw new AppError(
      "invalid_request",
      `Choose a ${input.provider} account before importing that export.`,
    );
  const parsed = previewFinanceCsv(input.provider, input.csv, destination.currencyCode, timezone);
  if ("problem" in parsed) throw new AppError("invalid_request", parsed.problem);
  // A bank timestamp and a CSV calendar date can be the same posting.
  // Normalize both the query bounds and the subsequent identity comparison.
  const day = financePostingDay(timezone);
  const stored = parsed.rows.length
    ? await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            eq(financeTransactions.accountId, destination.id),
            gte(day, parsed.from),
            lte(day, parsed.to),
          ),
        )
    : [];
  const existing = localPostingDates(stored, timezone);
  const byId = new Map(existing.map((item) => [item.providerTransactionId, item]));
  // Anonymous imports have no evidence of a distinct provider ID. Retain their
  // multiplicity separately so changing which export has IDs is symmetric.
  const existingGroups = new Map<string, Set<string>>();
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  for (const item of existing) {
    if (!item.providerTransactionId) continue;
    const key = financeCsvIdentity({
      date: item.transactionDate,
      amount: item.amount / 100,
      merchant: item.merchant,
      notes: item.notes,
      direction: item.direction,
      currencyCode: item.currencyCode ?? destination.currencyCode,
    });
    const ids = existingGroups.get(key) ?? new Set<string>();
    ids.add(item.providerTransactionId);
    existingGroups.set(key, ids);
  }
  const anonymousIds = new Set<string>();
  for (const [key, group] of existingGroups) {
    for (const id of group) if (id.startsWith("anonymous:")) anonymousIds.add(id);
    // Older clients hashed anonymous ordinals without retaining the namespace.
    for (let n = 1; n <= group.size; n++) {
      const legacy = digest(`${input.provider}:anonymous:fallback:${key}:${n}`);
      if (group.has(legacy)) anonymousIds.add(legacy);
    }
  }
  const repairs: Array<{ id: string; revision: bigint; direction: "expense" | "income" }> = [];
  const known = new Set<string>();
  let duplicates = parsed.duplicates;
  let ambiguous = 0;
  const candidates = parsed.rows.map((row) => {
    const providerTransactionId = row.identified
      ? digest(`${input.provider}:${row.externalId}`)
      : `anonymous:${digest(`${input.provider}:${row.externalId}`)}`;
    const key = financeCsvIdentity(row);
    return { row, providerTransactionId, key, prior: byId.get(providerTransactionId) };
  });
  // Remove exact matches first. Then consume blank-to-ID overlaps before
  // letting new anonymous rows consume any remaining IDs. File order is irrelevant.
  const records = candidates
    .toSorted(
      (a, b) =>
        Number(!!b.prior) - Number(!!a.prior) ||
        Number(b.row.identified) - Number(a.row.identified) ||
        a.providerTransactionId.localeCompare(b.providerTransactionId),
    )
    .flatMap(({ row, providerTransactionId, key, prior }) => {
      const group = existingGroups.get(key);
      if (prior) {
        if (
          prior.amount !== Math.round(row.amount * 100) ||
          prior.merchant !== row.merchant ||
          prior.direction !== row.direction ||
          (row.providerDirection &&
            prior.providerDirection &&
            prior.providerDirection !== row.providerDirection) ||
          prior.transactionDate !== row.date ||
          (prior.currencyCode ?? destination.currencyCode) !== row.currencyCode
        )
          throw new AppError(
            "conflict",
            "A transaction ID is already recorded with different details. Review the original entry.",
          );
        if (row.providerDirection && !prior.providerDirection && row.identified) {
          repairs.push({
            id: prior.id,
            revision: prior.contextualRevision,
            direction: row.providerDirection,
          });
        } else if (row.providerDirection && !prior.providerDirection) ambiguous++;
        else duplicates++;
        group?.delete(providerTransactionId);
        return [];
      }
      if (group?.size) {
        const overlap = row.identified
          ? [...group].find((id) => anonymousIds.has(id))
          : group.values().next().value;
        if (overlap) {
          group.delete(overlap);
          ambiguous++;
          return [];
        }
      }
      known.add(providerTransactionId);
      return [{ ...row, providerTransactionId }];
    });
  const summary = {
    importable: records.length,
    ...(repairs.length ? { directionRepairs: repairs.length } : {}),
    duplicates,
    unsupported: parsed.unsupported,
    ambiguous,
  };
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        userId,
        destination.id,
        destination.currencyCode,
        timezone,
        input.provider,
        input.csv,
        summary,
        [...known].sort(),
        existing.map((item) => [item.id, item.contextualRevision.toString()]).sort(),
      ]),
    )
    .digest("hex");
  if (lock && input.previewRevision && revision !== input.previewRevision)
    throw new AppError("conflict", "This account changed. Preview the export again.");
  if (lock && repairs.length && !input.previewRevision)
    throw new AppError(
      "conflict",
      "Preview the statement directions before repairing these transfers.",
    );
  return { destination, records, repairs, summary: { ...summary, revision } };
}
