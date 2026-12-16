import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  financeAccounts,
  financeTransactions,
  users,
} from "@personal-os/database";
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
      // Distinguish current stable IDs from unlabelled pre-migration hashes
      // even for accounts without a known currency or precise instant.
      let providerTransactionId = row.identified ? `identified:${hash}` : dayId;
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
        legacyId: digest(`${input.provider}:${row.legacy.legacyExternalId}`),
      };
    })
    .toSorted(
      (a, b) =>
        Number(b.row.identified) - Number(a.row.identified) ||
        a.providerTransactionId.localeCompare(b.providerTransactionId),
    );
  const stableIds = candidates
    .filter((c) => c.row.identified)
    .flatMap((c) => [c.providerTransactionId, c.dayId]);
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
      providerDirection: item.providerDirection,
      direction: item.direction,
      currencyCode: item.currencyCode ?? destination.currencyCode,
    });
    const ids = existingGroups.get(key) ?? new Set<string>();
    ids.add(item.providerTransactionId);
    existingGroups.set(key, ids);
    groupsById.set(item.providerTransactionId, ids);
  }
  // Distinguish early signed imports from the original sign-reversing
  // parser when neither ID nor currency is labelled. A recreated legacy
  // digest proves the signed parser was used. Either copy may keep the
  // original note. Never use a changed annotation to prove a new purchase.
  const signedDigests = new Set<string>();
  if (
    existing.some(
      (item) =>
        !item.currencyCode &&
        item.providerTransactionId &&
        /^[a-f0-9]{64}$/.test(item.providerTransactionId),
    )
  ) {
    const counts = new Map<string, number>();
    const remember = (facts: unknown[]) => {
      const key = JSON.stringify(facts);
      const ordinal = (counts.get(key) ?? 0) + 1;
      counts.set(key, ordinal);
      const id = digest(`${input.provider}:anonymous:fallback:${key}:${ordinal}`);
      if (byId.has(id)) signedDigests.add(id);
    };
    for (const item of existing)
      remember([
        item.transactionDate,
        item.direction,
        item.amount,
        item.currencyCode,
        item.merchant,
        item.notes,
      ]);
    for (const row of parsed.rows)
      remember([
        row.date,
        row.direction,
        Math.round(row.amount * 100),
        row.currencyCode,
        row.merchant,
        row.notes,
      ]);
  }
  // Before the ID namespace, anonymous ordinals included editable notes.
  // A bare digest cannot prove a distinct provider ID from the posting alone.
  // Keep such matches uncertain unless the original import audit proves more.
  function anonymousOrUnlabelled(id: string) {
    return id.startsWith("anonymous:") || /^[a-f0-9]{64}$/.test(id);
  }
  const repairs: Array<{ id: string; revision: bigint; direction: "expense" | "income" }> = [];
  let duplicates = parsed.duplicates;
  let ambiguous = 0;
  type Candidate = (typeof candidates)[number];
  // The original importer discarded offsets, used unprefixed hashes and
  // omitted the currency. Never borrow a neighboring modern posting.
  function historical(id: string) {
    const prior = byId.get(id);
    return (
      !instants.has(id) &&
      !signedDigests.has(id) &&
      /^[a-f0-9]{64}$/.test(id) &&
      prior?.currencyCode === null &&
      prior.direction !== "transfer"
    );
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
    if (alternateDay || (!row.identified && prior.notes !== row.notes)) ambiguous++;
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
  function overlap({ row, key }: Candidate, mode: "instant" | "day", unsigned = false) {
    const stamp = row.timestamp;
    if ((mode === "instant" && !stamp) || (unsigned && !row.providerDirection)) return false;
    const group = existingGroups.get(
      unsigned ? financeCsvIdentity({ ...row, providerDirection: null }) : key,
    );
    if (!group) return false;
    for (const id of group) {
      if (row.identified && !anonymousOrUnlabelled(id)) continue;
      if (mode === "instant" && stamp && instants.get(id) !== Date.parse(stamp.instant)) continue;
      if (mode === "day" && stamp && instants.has(id)) continue;
      // On the printed day, compare old records using the original parser's
      // sign convention. A modern credit can look like a historical debit.
      if (row.legacy.sourceDate === row.date && historical(id)) continue;
      group.delete(id);
      ambiguous++;
      return true;
    }
    return false;
  }
  const unresolved = remaining
    .filter((c) => !overlap(c, "instant"))
    .filter((c) => !overlap(c, "day"))
    // Match old unsigned transfers only after consuming all evidenced signs.
    .filter((c) => !overlap(c, "instant", true))
    .filter((c) => !overlap(c, "day", true))
    .filter(({ legacyId }) => {
      if (!historical(legacyId) || !groupsById.get(legacyId)?.delete(legacyId)) return true;
      ambiguous++;
      return false;
    });

  // Legacy anonymous digests included the file index. A reordered export or
  // a subset can lose that match. Consume each remaining historical posting
  // once by the source facts, even if the newer export supplies an ID.
  const legacyKey = (date: string, merchant: string, direction: string, cents: number) =>
    JSON.stringify([date, merchant, direction, cents]);
  // An older anonymous export hashed the row index, so a later identified
  // export can lose its match when reordered. The original import audit and
  // posting share the database transaction timestamp. Its row count bounds
  // the possible positions. Keep missing evidence and large searches ambiguous.
  const oldIds = existing.flatMap((row) =>
    row.providerTransactionId &&
    historical(row.providerTransactionId) &&
    groupsById.get(row.providerTransactionId)?.has(row.providerTransactionId)
      ? [row.id]
      : [],
  );
  const sizes = new Map<string, number>();
  if (oldIds.length && unresolved.some((c) => c.row.identified)) {
    const evidence = await tx
      .select({ id: financeTransactions.id, after: auditEvents.after })
      .from(financeTransactions)
      .innerJoin(
        auditEvents,
        and(
          eq(auditEvents.userId, financeTransactions.userId),
          eq(auditEvents.entityId, financeTransactions.accountId),
          eq(auditEvents.entityType, "finance_account"),
          eq(auditEvents.action, "finance.csv_imported"),
          eq(auditEvents.createdAt, financeTransactions.createdAt),
        ),
      )
      .where(
        and(
          eq(financeTransactions.userId, userId),
          eq(financeTransactions.accountId, destination.id),
          sql`${financeTransactions.id}=ANY(${sql.param(oldIds)}::uuid[])`,
        ),
      );
    for (const { id, after } of evidence) {
      const added = after?.imported,
        skipped = after?.skipped;
      if (
        typeof added === "number" &&
        typeof skipped === "number" &&
        added > 0 &&
        skipped >= 0 &&
        Number.isSafeInteger(added + skipped)
      )
        sizes.set(id, Math.max(sizes.get(id) ?? 0, added + skipped));
    }
  }
  // Bound hashing per preview, not per line. Identical signed facts need
  // just one pass, even if an export repeats a merchant thousands of times.
  let remainingChecks = 20_000;
  const comparedPrefixes = new Set<string>();
  const historicalGroups = new Map<string, { anonymous: number; unknown: Set<string> }>();
  for (const prior of existing) {
    const id = prior.providerTransactionId;
    if (!id || !historical(id) || !groupsById.get(id)?.has(id)) continue;
    const key = legacyKey(prior.transactionDate, prior.merchant, prior.direction, prior.amount);
    const group = historicalGroups.get(key) ?? { anonymous: 0, unknown: new Set<string>() };
    group.unknown.add(id);
    historicalGroups.set(key, group);
  }
  const records = unresolved
    .filter(({ row }) => {
      const stamp = row.legacy;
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
      const prefix = stamp.legacyExternalId.slice(0, stamp.legacyExternalId.lastIndexOf(":") + 1);
      const comparison = JSON.stringify([key, prefix]);
      if (row.identified && !changed && group.unknown.size && !comparedPrefixes.has(comparison)) {
        comparedPrefixes.add(comparison);
        const possible = new Set<string>();
        let position = 0;
        for (const id of group.unknown) {
          const prior = byId.get(id);
          const count = prior && sizes.get(prior.id);
          if (!count || count > remainingChecks + position) {
            group.unknown.delete(id);
            group.anonymous++;
            continue;
          }
          while (position < count) {
            possible.add(digest(`${input.provider}:${prefix}${position++}`));
            remainingChecks--;
          }
          if (possible.has(id)) {
            group.unknown.delete(id);
            group.anonymous++;
          }
        }
      }
      const first = group.unknown.values().next().value;
      if ((!row.identified || changed) && first) group.unknown.delete(first);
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
