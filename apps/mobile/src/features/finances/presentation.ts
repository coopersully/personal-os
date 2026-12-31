import {
  dateIn,
  type FinanceReviewCase,
  type FinanceTransaction,
  financeMovementDirection,
  financeStoredAmountPrecision,
} from "@personal-os/domain";

export function formatMoney(
  value: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (value == null || !Number.isFinite(value)) return "Unavailable";
  currency ||= "USD";
  return new Intl.NumberFormat(currency === "USD" ? "en-US" : undefined, {
    ...financeStoredAmountPrecision,
    style: "currency",
    currency,
    currencyDisplay: currency === "USD" ? "symbol" : "code",
  }).format(value);
}
export function upcomingScope(timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (key: string) => Number(parts.find((item) => item.type === key)?.value);
  const start = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 30);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export function expectedAmount(item: {
  source: { kind: "income" | "obligation" };
  remainingExpectedCents: number | null;
  currencyCode: string;
}) {
  if (item.remainingExpectedCents == null) return "Unavailable";
  return `${item.source.kind === "income" ? "+" : "−"}${formatMoney(item.remainingExpectedCents / 100, item.currencyCode)}`;
}

export function formatLocalDate(date: string, withYear = false) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

/** The day something happened, on the clock of the account's zone once that is known. */
export function formatRecordedDay(at: string, timezone: string | undefined) {
  return formatLocalDate(timezone ? dateIn(timezone, new Date(at)) : at.slice(0, 10));
}

/** Legacy records use the product's USD default; explicit source currencies remain authoritative. */
export function recordAmount(
  value: number | null | undefined,
  currency: string | null | undefined,
) {
  return formatMoney(value, currency);
}

/** Human-readable fallback for server enum vocabulary; preserve ordinary descriptions. */
export function financeLabel(value: string) {
  const labels: Record<string, string> = {
    registration_missing: "Set up a Finance assistant to send messages.",
    registration_paused: "Your Finance assistant is paused.",
    connection_disconnected: "Reconnect your Finance assistant to send messages.",
    needs_reauth: "Reconnect needed",
    pending_review: "Awaiting review",
    needs_input: "Needs your input",
    current: "Up to date",
    stale: "Update needed",
    retrying: "Updating",
    blocked: "Needs attention",
    applied: "Completed",
    failed: "Not completed",
    manual: "Manual",
    plaid: "Connected bank",
    partially_matched: "Partially paid",
    matched: "Paid",
    expected: "Expected",
    card_purpose_mismatch: "Doesn’t fit the card",
  };
  return (
    labels[value] ?? value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())
  );
}

/** Display the movement at this account without turning transfers into spending. */
export function transactionAmount(
  item: Pick<FinanceTransaction, "amount" | "direction" | "providerDirection" | "currencyCode">,
) {
  const direction = financeMovementDirection(item);
  const amount = recordAmount(Math.abs(item.amount), item.currencyCode);
  return direction
    ? (direction === "expense" ? "−" : "+") + amount
    : `${amount} · Direction unknown`;
}

/** Format civil dates without converting them to the viewer's local midnight. */
export function dateRangeLabel(
  from?: string,
  through?: string,
  currentYear = String(new Date().getFullYear()),
  separator = " to ",
) {
  const withYear = [from, through].some((date) => date && date.slice(0, 4) !== currentYear);
  const local = (date: string) => formatLocalDate(date, withYear);
  if (from && through)
    return from === through ? local(from) : `${local(from)}${separator}${local(through)}`;
  if (from) return `From ${local(from)}`;
  return through ? `Through ${local(through)}` : "";
}

export function reviewStatus(
  item: Pick<FinanceTransaction, "needsReview" | "hasOpenReview" | "matchingTransfer">,
) {
  if (item.matchingTransfer) return null;
  if (item.hasOpenReview) return item.needsReview ? "Flagged · Open review" : "Open review";
  if (item.needsReview) return item.hasOpenReview === false ? "Flagged for review" : "Needs review";
  return null;
}

export function reviewEditsCategory(review: FinanceReviewCase) {
  return ["low_confidence", "unknown_merchant", "one_time", "possible_transfer"].includes(
    review.reason,
  );
}
