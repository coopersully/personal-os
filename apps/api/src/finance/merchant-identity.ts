import { financeBillMerchantKey as normalizedMerchant } from "@personal-os/domain";

export function titleCaseMerchant(value: string) {
  return value
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .replace(/\b(Usa|Llc|Inc|Ny|Ca)\b/g, (word) => word.toUpperCase());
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
