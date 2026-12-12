import { createHash } from "node:crypto";
import { type Database, financeAccounts, financeTransactions } from "@personal-os/database";
import {
  type FinanceCsvImportInput,
  financeCsvIdentity,
  previewFinanceCsv,
} from "@personal-os/domain";
import { and, eq, gte, lte } from "drizzle-orm";
import { AppError } from "./errors.js";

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
    .select()
    .from(financeAccounts)
    .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.id, input.accountId)))
    .limit(1);
  const [destination] = await (lock ? query.for("update") : query);
  if (!destination) throw new AppError("not_found", "The financial account was not found.");
  if (destination.provider !== input.provider)
    throw new AppError(
      "invalid_request",
      `Choose a ${input.provider} account before importing that export.`,
    );
  const parsed = previewFinanceCsv(input.provider, input.csv, destination.currencyCode);
  if ("problem" in parsed) throw new AppError("invalid_request", parsed.problem);
  const existing = parsed.rows.length
    ? await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            eq(financeTransactions.accountId, destination.id),
            gte(financeTransactions.transactionDate, parsed.from),
            lte(financeTransactions.transactionDate, parsed.to),
          ),
        )
    : [];
  const byId = new Map(existing.map((item) => [item.providerTransactionId, item]));
  const occurrences = new Map<string, number>();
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
    occurrences.set(key, (occurrences.get(key) ?? 0) + 1);
  }
  const known = new Set<string>();
  let duplicates = parsed.duplicates;
  let ambiguous = 0;
  const records = parsed.rows
    .toSorted((a, b) => Number(b.identified) - Number(a.identified))
    .flatMap((row) => {
      const providerTransactionId = createHash("sha256")
        .update(input.provider + (row.identified ? ":" : ":anonymous:") + row.externalId)
        .digest("hex");
      const key = financeCsvIdentity(row);
      const count = occurrences.get(key) ?? 0;
      const prior = byId.get(providerTransactionId);
      if (prior) {
        if (
          prior.amount !== Math.round(row.amount * 100) ||
          prior.merchant !== row.merchant ||
          prior.direction !== row.direction ||
          prior.transactionDate !== row.date ||
          (prior.currencyCode ?? destination.currencyCode) !== row.currencyCode
        )
          throw new AppError(
            "conflict",
            "A transaction ID is already recorded with different details. Review the original entry.",
          );
        duplicates++;
        occurrences.set(key, Math.max(0, count - 1));
        return [];
      }
      if (!row.identified && count > 0) {
        occurrences.set(key, count - 1);
        ambiguous++;
        return [];
      }
      known.add(providerTransactionId);
      return [{ ...row, providerTransactionId }];
    });
  const summary = {
    importable: records.length,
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
        input.provider,
        input.csv,
        summary,
        [...known].sort(),
      ]),
    )
    .digest("hex");
  if (lock && input.previewRevision && revision !== input.previewRevision)
    throw new AppError("conflict", "This account changed. Preview the export again.");
  return { destination, records, summary: { ...summary, revision } };
}
