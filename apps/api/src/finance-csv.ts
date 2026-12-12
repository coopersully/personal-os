import { createHash } from "node:crypto";
import { type Database, financeAccounts, financeTransactions, users } from "@personal-os/database";
import {
  type FinanceCsvImportInput,
  financeCsvIdentity,
  previewFinanceCsv,
} from "@personal-os/domain";
import { and, eq, gte, lte, or, sql } from "drizzle-orm";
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
  // A date-only import names a calendar day. A timestamped import names an
  // instant, even when the owner later changes their planning timezone.
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");
  const occurrences = new Map<string, number>();
  let from = parsed.from;
  let to = parsed.to;
  const candidates = parsed.rows
    .map((row) => {
      const key = financeCsvIdentity(row);
      const hash = digest(`${input.provider}:${row.externalId}`);
      const dayId = row.identified ? hash : `anonymous:${hash}`;
      let providerTransactionId = dayId;
      const stamp = row.timestamp;
      if (stamp) {
        if (stamp.sourceDate < from) from = stamp.sourceDate;
        if (stamp.sourceDate > to) to = stamp.sourceDate;
        if (!row.identified) {
          const instantKey = financeCsvIdentity({ ...row, date: stamp.instant });
          const ordinal = (occurrences.get(instantKey) ?? 0) + 1;
          occurrences.set(instantKey, ordinal);
          providerTransactionId = `anonymous:${digest(`${input.provider}:timestamp:${instantKey}:${ordinal}`)}`;
        }
      }
      return {
        row,
        key,
        dayId,
        providerTransactionId,
        legacyId: stamp ? digest(`${input.provider}:${stamp.legacyExternalId}`) : undefined,
      };
    })
    .toSorted(
      (a, b) =>
        Number(b.row.identified) - Number(a.row.identified) ||
        a.providerTransactionId.localeCompare(b.providerTransactionId),
    );
  const stableIds = candidates.filter((c) => c.row.identified).map((c) => c.providerTransactionId);
  // Look up stable IDs outside the statement window too. A changed posting date
  // must conflict at preview, rather than surprising the owner on insert.
  const day = financePostingDay(timezone);
  const stored = parsed.rows.length
    ? await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            eq(financeTransactions.accountId, destination.id),
            or(
              and(gte(day, from), lte(day, to)),
              stableIds.length
                ? sql`${financeTransactions.providerTransactionId} = ANY(${sql.param(stableIds)}::text[])`
                : undefined,
            ),
          ),
        )
    : [];
  const instants = new Map(
    stored
      .filter((item) => item.transactionDate.includes("T"))
      .map((item) => [item.providerTransactionId, Date.parse(item.transactionDate)]),
  );
  const existing = localPostingDates(stored, timezone);
  const byId = new Map(existing.map((item) => [item.providerTransactionId, item]));
  const existingGroups = new Map<string, Set<string>>();
  const groupsById = new Map<string, Set<string>>();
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
    groupsById.set(item.providerTransactionId, ids);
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
  let duplicates = parsed.duplicates;
  let ambiguous = 0;
  type Candidate = (typeof candidates)[number];
  // The original importer discarded offsets, used unprefixed hashes and
  // omitted the currency. Never borrow a neighboring modern posting.
  function historical(id: string) {
    return !instants.has(id) && !id.startsWith("anonymous:") && byId.get(id)?.currencyCode === null;
  }
  function exact({ row }: Candidate, id: string) {
    const prior = byId.get(id);
    if (!prior || !groupsById.get(id)?.delete(id)) return false;
    const alternateDay = prior.transactionDate !== row.date;
    if (
      prior.amount !== Math.round(row.amount * 100) ||
      prior.merchant !== row.merchant ||
      prior.direction !== row.direction ||
      (row.providerDirection &&
        prior.providerDirection &&
        prior.providerDirection !== row.providerDirection) ||
      (alternateDay && !(historical(id) && row.timestamp?.sourceDate === prior.transactionDate)) ||
      (row.timestamp &&
        instants.has(id) &&
        Date.parse(row.timestamp.instant) !== instants.get(id)) ||
      (prior.currencyCode ?? destination.currencyCode) !== row.currencyCode
    )
      throw new AppError(
        "conflict",
        "A transaction ID is already recorded with different details. Review the original entry.",
      );
    if (alternateDay) ambiguous++;
    else if (row.providerDirection && !prior.providerDirection && row.identified) {
      repairs.push({
        id: prior.id,
        revision: prior.contextualRevision,
        direction: row.providerDirection,
      });
    } else if (row.providerDirection && !prior.providerDirection) ambiguous++;
    else duplicates++;
    return true;
  }
  // Allocate exact identities before weaker evidence. Match each stored row at
  // most once, even when a file includes both sides of a calendar boundary.
  const unmatched = candidates.filter((c) => !exact(c, c.providerTransactionId));
  const remaining = unmatched.filter(
    (c) => c.dayId === c.providerTransactionId || !exact(c, c.dayId),
  );
  function overlap({ row, key, legacyId }: Candidate, mode: "instant" | "day") {
    const stamp = row.timestamp;
    if (mode === "instant" && !stamp) return false;
    const group = existingGroups.get(key);
    if (!group) return false;
    for (const id of group) {
      if (row.identified && !anonymousIds.has(id) && id !== legacyId) continue;
      if (mode === "instant" && stamp && instants.get(id) !== Date.parse(stamp.instant)) continue;
      if (mode === "day" && stamp && instants.has(id)) continue;
      // On the printed day, compare old records using the original parser's
      // sign convention. A modern credit can look like a historical debit.
      if (stamp?.sourceDate === row.date && historical(id)) continue;
      group.delete(id);
      ambiguous++;
      return true;
    }
    return false;
  }
  const unresolved = remaining
    .filter((c) => !overlap(c, "instant"))
    .filter((c) => !overlap(c, "day"))
    .filter(({ legacyId }) => {
      if (!legacyId || !historical(legacyId) || !groupsById.get(legacyId)?.delete(legacyId))
        return true;
      ambiguous++;
      return false;
    });

  // Legacy anonymous digests included the file index. A reordered export or
  // a subset can lose that match. Consume each remaining historical posting
  // once by the source facts, even if the newer export supplies an ID.
  const legacyKey = (date: string, merchant: string, direction: string, cents: number) =>
    JSON.stringify([date, merchant, direction, cents]);
  const historicalGroups = new Map<string, { anonymous: number; unknown: number }>();
  for (const prior of existing) {
    const id = prior.providerTransactionId;
    if (!id || !historical(id) || !groupsById.get(id)?.has(id)) continue;
    const key = legacyKey(prior.transactionDate, prior.merchant, prior.direction, prior.amount);
    const group = historicalGroups.get(key) ?? { anonymous: 0, unknown: 0 };
    if (anonymousIds.has(id)) group.anonymous++;
    else group.unknown++;
    historicalGroups.set(key, group);
  }
  const records = unresolved
    .filter(({ row }) => {
      const stamp = row.timestamp;
      if (!stamp) return true;
      const key = legacyKey(
        stamp.sourceDate,
        stamp.legacyMerchant,
        stamp.legacyDirection,
        Math.round(row.amount * 100),
      );
      const group = historicalGroups.get(key);
      if (!group) return true;
      // Keep distinct provider IDs if both parsers agreed on the payment.
      // Reserve proven anonymous entries for matches that require them.
      const changed =
        stamp.legacyMerchant !== row.merchant || stamp.legacyDirection !== row.direction;
      if ((!row.identified || changed) && group.unknown) group.unknown--;
      else if (group.anonymous) group.anonymous--;
      else return true;
      ambiguous++;
      return false;
    })
    .map(({ row, providerTransactionId }) => ({
      ...row,
      date: row.timestamp?.instant ?? row.date,
      providerTransactionId,
    }));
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
        records.map((record) => record.providerTransactionId).sort(),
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
