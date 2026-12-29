import type { FinanceConversationMessage } from "@personal-os/domain";

type Reference = FinanceConversationMessage["recordRefs"][number];
/** A deleted target may have no current metadata. Keep even identical references distinguishable. */
export function financeReferenceLabel(ref: Reference, refs: Reference[], fallback: string) {
  if (ref.kind === "account") return ref.displayLabel ?? fallback;
  if (ref.kind !== "transaction") return fallback;
  const matches = refs.filter(
    (r) => r.kind === "transaction" && r.displayLabel === ref.displayLabel,
  );
  const label = ref.displayLabel ?? fallback;
  return matches.length > 1 ? `${label} (${matches.indexOf(ref) + 1} of ${matches.length})` : label;
}
