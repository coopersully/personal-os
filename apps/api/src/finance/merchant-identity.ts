import { financeBillMerchantKey as normalizedMerchant } from "@personal-os/domain";

const everyWordCapital = (value: string) =>
  value
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\b(Usa|Llc|Inc|Ny|Ca)\b/g, (word) => word.toUpperCase());

/**
 * A readable name for a bank's description. It keeps the punctuation and capitals the bank already
 * gets right ("Joe's Pizza", "Chick-fil-A", "MTA") and settles the ones it shouts.
 */
export function titleCaseMerchant(value: string) {
  const given = value
    .normalize("NFKC")
    .replace(/[®™]/gu, "")
    // A star before digits is a processor's reference, which can tell two pay sources apart.
    .replace(/\*(?!\d)/g, " ")
    // American Express runs a cut-off "NEW YORK" into the name before it.
    .replace(/(\p{Ll}{3})new$/u, "$1")
    .trim()
    .replace(/\s+/g, " ");
  if (!given) return value.trim();
  // Three capitals alone are initials: MTA, UPS, CVS.
  if (/^\p{Lu}{2,3}$/u.test(given)) return given;
  const shouted = given === given.toUpperCase();
  const quiet = given === given.toLowerCase();
  return (quiet ? given.replaceAll("-", " ") : given).replace(/[\p{L}\p{N}'’]+/gu, (word) => {
    if (/^(?:usa|llc|inc|ny|ca)$/i.test(word) && (shouted || quiet)) return word.toUpperCase();
    if (!shouted && !quiet && !/^\p{Lu}{5,}$/u.test(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
}

/**
 * The name to show for a transaction. Merchants saved before names kept their punctuation are
 * called "Joe S Pizza"; those read from the bank's description again, and a name anyone chose stays.
 */
export function merchantLabel(raw: string, saved: string | null | undefined) {
  const readable = titleCaseMerchant(raw.replace(/[*#]\d+\b/g, " ").trim() || raw);
  return !saved || saved === everyWordCapital(normalizedMerchant(raw) || raw) ? readable : saved;
}

export { normalizedMerchant };

/** Keep processor references that the bill matcher removes as store numbers. */
export function payrollDescriptor(label: string) {
  return normalizedMerchant(label.normalize("NFKC").replace(/[*#](?=\d)/gu, " "));
}

/** A pay source the person typed in keeps its exact punctuation. */
export function exactPayerName(name: string) {
  return name.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
}

/** Whether a deposit's bank description is this pay source's own, by the schedule refresh's rules. */
export function isPayrollDeposit(row: Parameters<typeof payrollSourceLabel>[0], merchant: string) {
  return (
    payrollDescriptor(merchant) === payrollDescriptor(payrollSourceLabel(row)) &&
    (!row.payer.startsWith("manual:") ||
      exactPayerName(merchant) === exactPayerName(row.displayName))
  );
}

export function payrollSourceLabel(row: {
  payer: string;
  accountId: string | null;
  displayName: string;
}) {
  if (row.payer.startsWith("manual:")) return row.displayName;
  const stored = row.payer.trim();
  if (!row.accountId) return stored;
  const suffix = `:${row.accountId}`;
  const label = stored.toLowerCase().endsWith(suffix.toLowerCase())
    ? stored.slice(0, -suffix.length).trim()
    : stored;
  // Older inferred keys discarded #123 and *456. Recover the exact reference
  // from the original display label only when this is its old collapsed key.
  const legacy = normalizedMerchant(row.displayName);
  if (payrollDescriptor(label) === legacy && payrollDescriptor(row.displayName) !== legacy)
    return row.displayName;
  return label;
}
