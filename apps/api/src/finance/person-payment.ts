import { normalizedMerchant } from "./merchant-identity.js";

const apps = /^(venmo|zelle|cash ?app|apple cash|paypal)\b/i;

/** The payment app a merchant name starts with. Banks often send only this, never the person. */
export function paymentApp(merchant: string): string | null {
  return apps.exec(merchant.trim())?.[1]?.toLowerCase().replace(/\s/g, "") ?? null;
}

/** Payments to people share one name, so only one of them is worth asking about at a time. */
export function oneQuestionPerPerson<T>(
  rows: readonly T[],
  merchant: (row: T) => string,
  asked: readonly string[],
): T[] {
  const taken = new Set(asked.filter(paymentApp).map(normalizedMerchant));
  return rows.filter((row) => !taken.has(normalizedMerchant(merchant(row))));
}

type PersonPaymentRow = {
  accountId: string;
  amount: number;
  categoryDecidedAt?: Date | null;
  direction: string;
  id: string;
  merchant: string;
  pending?: boolean;
  providerDirection?: string | null;
  reconciliationStatus: string | null;
  transactionDate: string;
  transferGroupId?: string | null;
};
const day = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`) / 86_400_000;

const checkDeposit = /\bcheck deposit\b/i;
// A row already sorted, or already matched to something else, can't be the other side too.
const settled = new Set(["confirmed", "matched", "not_applicable"]);

/**
 * App payments, check deposits and credit card charges that an older import stored as transfers,
 * so they counted as neither spending nor income. The bank's direction is right unless another
 * account shows the other side, or the person connected that app as an account of their own.
 */
export function misfiledPersonPayments<T extends PersonPaymentRow>(
  rows: readonly T[],
  accounts: readonly {
    confirmedRole?: string | null;
    id: string;
    institution: string;
    name: string;
  }[],
  today: string,
  windowDays = 6,
): T[] {
  const ownApps = new Set(
    accounts.flatMap((account) =>
      [account.institution, account.name].flatMap((name) => paymentApp(name) ?? []),
    ),
  );
  const cards = new Set(
    accounts.filter((row) => row.confirmedRole === "credit_card").map((row) => row.id),
  );
  return rows.filter((row) => {
    const app = paymentApp(row.merchant);
    const outside = app
      ? !ownApps.has(app)
      : row.providerDirection === "income"
        ? checkDeposit.test(row.merchant)
        : cards.has(row.accountId);
    if (
      !outside ||
      row.pending ||
      row.direction !== "transfer" ||
      !row.providerDirection ||
      row.reconciliationStatus !== "candidate" ||
      row.transferGroupId ||
      row.categoryDecidedAt ||
      // The other side can still arrive.
      day(today) - day(row.transactionDate) <= windowDays
    )
      return false;
    return !rows.some(
      (other) =>
        other.accountId !== row.accountId &&
        !other.transferGroupId &&
        !settled.has(other.reconciliationStatus ?? "") &&
        other.amount === row.amount &&
        (other.providerDirection ?? other.direction) !== row.providerDirection &&
        Math.abs(day(other.transactionDate) - day(row.transactionDate)) <= windowDays,
    );
  });
}
