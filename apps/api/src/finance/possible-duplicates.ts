/** Repeated same-day fares and peer payments are normal, never duplicate evidence. */
const routineRepeatMerchant = /^(mta|venmo)$/iu;

/** Whether a merchant's same-day repeats are routine rather than possible duplicates. */
export function isRoutineRepeatMerchant(merchant: string): boolean {
  return routineRepeatMerchant.test(merchant.normalize("NFKC").trim());
}
