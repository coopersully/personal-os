import { maxFinanceStoredAmount } from "./common.js";

/** The server accepts at most this many characters of CSV in one import. */
export const financeCsvLimit = 1_000_000;

export const financeCsvTooLarge =
  "This file is too large to import. Split it into smaller exports.";
/**
 * A file larger than this is not read into memory at all. A million characters of CSV are at
 * most four megabytes of UTF-8.
 */
export const financeCsvByteLimit = 4_000_000;

type Provider = "paypal" | "venmo" | "zelle";
export type ImportedFinanceRecord = {
  amount: number;
  currencyCode: string | null;
  date: string;
  /** Local date drives the preview. Preserve the instant for future owner
   * calendars and the printed date for historical export comparisons. */
  timestamp?: {
    instant: string;
    sourceDate: string;
  };
  /** Only used to compare historical imports. Preserve even for day-only rows. */
  legacy: {
    sourceDate: string;
    legacyExternalId: string;
    legacyMerchant: string;
    legacyDirection: "expense" | "income";
  };
  direction: "expense" | "income" | "transfer";
  providerDirection?: "expense" | "income";
  externalId: string;
  identified: boolean;
  merchant: string;
  notes: string | null;
};
export type FinanceCsvPreview =
  | {
      rows: ImportedFinanceRecord[];
      from: string;
      to: string;
      identified: boolean;
      duplicates: number;
      unsupported: number;
    }
  | { problem: string };
const headerKey = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "");

function parseRows(csv: string): string[][] | null {
  const rows: string[][] = [];
  let field = "";
  let quoted = false;
  let row: string[] = [];
  const end = () => {
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    field = "";
  };
  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index] as string;
    const next = csv[index + 1];
    if (character === '"' && quoted && next === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') quoted = !quoted;
    else if (character === "," && !quoted) {
      row.push(field.trim());
      field = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && next === "\n") index += 1;
      end();
    } else field += character;
  }
  end();
  return quoted ? null : rows;
}

// A bare date or a local clock reading already names a posting day. Only
// an explicit UTC designator or numeric offset identifies an instant.
function parseDate(text: string) {
  const clock = text.match(
    /[T ]([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d+))?)?(?: [AP]M| ?(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d))?$/iu,
  );
  const date = text.slice(0, clock?.index);
  const iso = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const us = date.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!iso && !us) return null;
  const year = Number(iso?.[1] ?? us?.[3]) + (us?.[3]?.length === 2 ? 2000 : 0);
  const month = Number(iso?.[2] ?? us?.[1]);
  const day = Number(iso?.[3] ?? us?.[2]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  )
    return null;
  const sourceDate = parsed.toISOString().slice(0, 10);
  const offset = clock?.[5];
  if (!offset) return { sourceDate };
  // Work from validated numeric fields so mobile and server runtimes never
  // parse a provider-specific timestamp in their own device timezone.
  const minutes =
    offset.toUpperCase() === "Z"
      ? 0
      : (offset.startsWith("-") ? -1 : 1) *
        (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2)));
  const milliseconds = Number((clock[4] ?? "").slice(0, 3).padEnd(3, "0"));
  parsed.setUTCHours(
    Number(clock[1]),
    Number(clock[2]) - minutes,
    Number(clock[3] ?? 0),
    milliseconds,
  );
  return { sourceDate, instant: parsed };
}

// Reproduce the literal-day importer's interpretation solely for comparing
// old ledger entries. Its default sign convention reversed Venmo payments.
function legacyPostingDirection(provider: Provider, raw: number, type: string) {
  if (/refund|payment received|credit|deposit|received/.test(type)) return "income";
  if (provider === "zelle" && /sent|payment/.test(type)) return "expense";
  return raw < 0 ? "income" : "expense";
}

function signedAmount(value: string) {
  // Venmo writes a space after the sign: "- $25.00".
  const normalized = value.replace(/^\((.*)\)$/, "-$1").replace(/^([+-]?)\s*\$\s*/, "$1");
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized.replaceAll(",", ""));
  return amount !== 0 && Math.abs(amount) <= maxFinanceStoredAmount ? amount : null;
}

/** Imported notes can be edited by the owner. Only statement facts identify
 * an anonymous posting or bridge exports where the bank adds or drops IDs.
 * Include the sign before assigning ordinals, separately from the current
 * transfer classification. The version keeps old note-based hashes distinct. */
export function financeCsvIdentity(
  item: Pick<
    ImportedFinanceRecord,
    "amount" | "date" | "direction" | "merchant" | "currencyCode"
  > & {
    providerDirection?: ImportedFinanceRecord["providerDirection"] | null;
  },
) {
  return JSON.stringify([
    "posting-v2",
    item.date,
    item.direction,
    Math.round(item.amount * 100),
    item.currencyCode,
    item.merchant,
    item.direction === "transfer" ? (item.providerDirection ?? null) : null,
  ]);
}

/** Pure preview shared by both clients and the authoritative server write. */
export function previewFinanceCsv(
  provider: Provider,
  csv: string,
  accountCurrency: string | null = null,
  timezone?: string,
): FinanceCsvPreview {
  let calendar: Intl.DateTimeFormat | undefined;
  if (!csv.trim()) return { problem: "This file is empty." };
  if (csv.length > financeCsvLimit) return { problem: financeCsvTooLarge };
  const parsed = parseRows(csv);
  if (!parsed) return { problem: "This file has a quoted value that is never closed." };
  const headerIndex = parsed.findIndex((cells) =>
    cells.some((cell) =>
      ["amount", "amounttotal", "netamount", "net", "gross"].includes(headerKey(cell)),
    ),
  );
  const [header, ...body] = parsed.slice(Math.max(0, headerIndex));
  if (!header || !body.length)
    return { problem: "This file needs a header row and at least one transaction." };
  const headers = header.map(headerKey);
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length)
    return { problem: "Two columns have the same heading. Choose an unambiguous export." };
  const rows: ImportedFinanceRecord[] = [];
  const ids = new Map<string, ImportedFinanceRecord>();
  const occurrences = new Map<string, number>();
  let duplicates = 0;
  let unsupported = 0;
  for (const [index, cells] of body.entries()) {
    const line = index + 2 + Math.max(0, headerIndex);
    if (cells.length > headers.length) return { problem: "Line " + line + " has extra columns." };
    const record = new Map(headers.map((key, i) => [key, cells[i] ?? ""]));
    const get = (...keys: string[]) => keys.map((key) => record.get(key)).find(Boolean) ?? "";
    const status = get("status", "transactionstatus", "paymentstatus").trim().toLowerCase();
    const type = get("type", "transactiontype").toLowerCase();
    const rawText = get("amount", "amounttotal", "netamount", "net", "gross");
    const dateText = get("date", "datetime", "dateandtime", "initiateddate");
    // Venmo opens and closes a statement with rows that hold only its balance.
    if (headerIndex >= 0 && !rawText && !dateText && !type && !get("transactionid", "id")) continue;
    if (
      (status &&
        !/^(?:completed?|success(?:ful)?|settled|sent|received|posted|paid|processed|cleared|issued)$/.test(
          status,
        )) ||
      /cancel|pending|failed|declined|void|denied/.test(type)
    ) {
      unsupported++;
      continue;
    }
    const raw = signedAmount(rawText);
    if (raw === null)
      return {
        problem: rawText
          ? "Line " + line + " has an amount that cannot be read: " + rawText
          : "Line " + line + " has no amount. The file needs an Amount column.",
      };
    const posting = parseDate(dateText);
    let date = posting?.sourceDate;
    if (posting?.instant) {
      if (!timezone)
        return { problem: "Set your account timezone before importing timestamped transactions." };
      // Reuse one formatter across the whole export, including large statements.
      try {
        calendar ??= new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        });
      } catch {
        return {
          problem: "Check your account timezone before importing timestamped transactions.",
        };
      }
      const parts = Object.fromEntries(
        calendar.formatToParts(posting.instant).map((part) => [part.type, part.value]),
      );
      date = `${parts.year}-${parts.month}-${parts.day}`;
    }
    if (!date || !posting)
      return {
        problem: dateText
          ? "Line " + line + " has a date that cannot be read: " + dateText
          : "Line " + line + " has no date. The file needs a Date column.",
      };
    const currencyCode = get("currency", "currencycode").toUpperCase() || accountCurrency;
    if (
      currencyCode &&
      (!/^[A-Z]{3}$/u.test(currencyCode) || (accountCurrency && currencyCode !== accountCurrency))
    ) {
      unsupported++;
      continue;
    }
    const descriptor = type + " " + status;
    const signedRefund =
      provider === "paypal" && /refund/.test(type) && (record.has("gross") || record.has("net"));
    const explicitIn = !signedRefund && /refund|credit|deposit|received/.test(descriptor);
    const explicitOut = !signedRefund && /sent|debit|withdrawal|purchase/.test(descriptor);
    if (explicitIn && explicitOut)
      return { problem: "Line " + line + " has conflicting payment directions." };
    const signed =
      (provider === "venmo" && (type === "payment" || record.has("amounttotal"))) ||
      (provider === "paypal" &&
        (record.has("gross") || record.has("net") || type.includes("payment")));
    const direction: ImportedFinanceRecord["direction"] = explicitIn
      ? "income"
      : explicitOut
        ? "expense"
        : /standard transfer|instant transfer/.test(type)
          ? "transfer"
          : (signed ? raw > 0 : raw < 0)
            ? "income"
            : "expense";
    const merchant =
      get(
        "name",
        direction === "expense" ? "to" : "from",
        "merchant",
        "description",
        "from",
        "to",
      ) || "Imported transaction";
    const notes = get("note", "memo", "subject") || null;
    const stable = get(
      "transactionid",
      "id",
      ...(provider === "zelle" ? ["confirmationnumber", "confirmationid"] : []),
    );
    if (merchant.length > 240 || (notes?.length ?? 0) > 4000 || stable.length > 512)
      return { problem: "Line " + line + " exceeds the supported field length." };
    // Before the signed-direction parser, the first name or sender won even
    // for outgoing payments. Reproduce that digest input only for comparison.
    const legacyMerchant =
      get("name", "from", "to", "merchant", "description") || "Imported transaction";
    const facts: Omit<ImportedFinanceRecord, "externalId" | "identified"> = {
      date,
      ...(posting.instant
        ? { timestamp: { instant: posting.instant.toISOString(), sourceDate: posting.sourceDate } }
        : {}),
      legacy: {
        sourceDate: posting.sourceDate,
        legacyMerchant,
        legacyDirection: legacyPostingDirection(provider, raw, type || get("status").toLowerCase()),
        legacyExternalId: `${posting.sourceDate}:${legacyMerchant}:${raw}:${index}`,
      },
      amount: Math.abs(raw),
      direction,
      merchant,
      notes,
      currencyCode,
      ...(direction === "transfer" && provider === "venmo"
        ? { providerDirection: raw > 0 ? "income" : "expense" }
        : {}),
    };
    const identity = financeCsvIdentity(facts);
    const previous = stable ? ids.get(stable) : undefined;
    if (previous) {
      if (
        financeCsvIdentity(previous) !== identity ||
        (previous.timestamp &&
          facts.timestamp &&
          previous.timestamp.instant !== facts.timestamp.instant)
      )
        return { problem: "Line " + line + " reuses a transaction ID with different details." };
      if (facts.timestamp && !previous.timestamp) {
        previous.timestamp = facts.timestamp;
        previous.legacy = facts.legacy;
      }
      duplicates++;
      continue;
    }
    const ordinal = (occurrences.get(identity) ?? 0) + 1;
    if (!stable) occurrences.set(identity, ordinal);
    const row = {
      ...facts,
      identified: !!stable,
      externalId: stable || "fallback:" + identity + ":" + ordinal,
    };
    if (stable) ids.set(stable, row);
    rows.push(row);
  }
  const dates = rows.map((row) => row.date).sort();
  return {
    rows,
    from: dates[0] ?? "",
    to: dates.at(-1) ?? "",
    identified: rows.every((row) => row.identified),
    duplicates,
    unsupported,
  };
}
