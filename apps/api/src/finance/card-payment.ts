import { dayNumber } from "@personal-os/domain";

const creditCardPaymentCategory = "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT";
/** Categories that agree with the provider's label: a payment or a transfer, not a purchase. */
export const paymentCategories = new Set(["LOAN_PAYMENTS", "Debt Payments", "Transfers"]);

/**
 * Either leg of a payment to a credit card whose purchases nohmi observes. Those
 * purchases were already spending, so the payment is neither spending nor a refund.
 *
 * `settled` must be true: the caller has established, with `settledCardPaymentIds`,
 * that this row pays a card whose purchases are observed. Otherwise the payment is the
 * only spending signal and still counts. A category the person, an agent or a merchant
 * rule decided overrides the provider's label only when it names something other than a
 * payment or transfer; confirming the label, or clearing the category, keeps the
 * exclusion.
 */
export function isCreditCardPaymentMovement(
  row: {
    category?: string | null;
    categorySource?: string | null;
    providerCategoryDetailed?: string | null;
  },
  settled: boolean,
) {
  return (
    settled && row.providerCategoryDetailed === creditCardPaymentCategory && !decidedPurchase(row)
  );
}

/** Someone, an agent or a rule filed it as something other than a payment or transfer. */
function decidedPurchase(row: { category?: string | null; categorySource?: string | null }) {
  return (
    ["user", "agent", "rule"].includes(row.categorySource ?? "") &&
    row.category != null &&
    !paymentCategories.has(row.category)
  );
}

/**
 * True for a planning-included credit card the provider is currently syncing, so its
 * purchases are observed. A manual liability, a loan, or a card awaiting
 * re-authentication does not qualify: its purchases may be unseen.
 */
export function observesCardPurchases(account: {
  includeInPlanning: boolean;
  kind: string;
  providerType?: string | null;
  status?: string | null;
}) {
  return (
    account.kind === "debt" &&
    account.includeInPlanning &&
    account.providerType === "credit" &&
    account.status === "connected"
  );
}

type CardPaymentRow = {
  accountId: string;
  amount: number;
  category?: string | null;
  categorySource?: string | null;
  currencyCode?: string | null;
  pending?: boolean;
  direction: string;
  id: string;
  providerCategoryDetailed?: string | null;
  transactionDate: string;
  /** Someone linked this row to the card's side of a payment, but that copy of the card is gone. */
  linkedPayment?: boolean;
};

/** A payment and the one card receipt it settled. */
export type CardPaymentPair = { payment: string; receipt: string };

/**
 * Card-payment rows that settle purchases nohmi observes, per card rather than per person.
 * The card-side leg on an observed card always qualifies. The funding-side leg does not name
 * the card it paid, so it qualifies only when an observed card received the same amount within
 * `windowDays`; each receipt settles one payment. A payment to an unlinked card finds no
 * receipt and stays in spending. When equal payments can't be told apart but the cards received
 * as many, all of them settled: only which one paid which stays unknown, so none is paired.
 */
export function settleCardPayments(
  rows: readonly CardPaymentRow[],
  cardAccountIds: ReadonlySet<string>,
  windowDays = 6,
): { settled: Set<string>; pairs: CardPaymentPair[] } {
  const settled = new Set<string>();
  const pairs: CardPaymentPair[] = [];
  if (cardAccountIds.size === 0) return { settled, pairs };
  const receipts: CardPaymentRow[] = [];
  const funding: CardPaymentRow[] = [];
  for (const row of rows) {
    if (row.pending || !row.currencyCode) continue;
    const labelled =
      isCreditCardPaymentMovement(row, true) || (row.linkedPayment && !decidedPurchase(row));
    if (cardAccountIds.has(row.accountId)) {
      if (row.direction === "expense") continue;
      if (labelled) settled.add(row.id);
      if (labelled || paymentCategories.has(row.category ?? "")) receipts.push(row);
    } else if (labelled && row.direction !== "income") funding.push(row);
  }
  // Equal amounts frequently recur on several cards. Require mutual, unique
  // payment evidence rather than claiming a receipt in iteration order.
  const compatible = (payment: CardPaymentRow, receipt: CardPaymentRow) =>
    payment.currencyCode === receipt.currencyCode &&
    receipt.amount === payment.amount &&
    Math.abs(dayNumber(receipt.transactionDate) - dayNumber(payment.transactionDate)) <= windowDays;
  const reaches = new Map(
    funding.map((payment) => [
      payment.id,
      new Set(receipts.filter((receipt) => compatible(payment, receipt)).map(({ id }) => id)),
    ]),
  );
  for (const payment of funding) {
    // Payments that share a receipt, directly or through another payment, settle together.
    const group = new Set([payment.id]);
    const received = new Set(reaches.get(payment.id));
    for (let size = 0; size !== group.size; ) {
      size = group.size;
      for (const [id, ids] of reaches)
        if (!group.has(id) && [...ids].some((receipt) => received.has(receipt))) {
          group.add(id);
          for (const receipt of ids) received.add(receipt);
        }
    }
    if (received.size >= group.size && settlesEach(group, reaches)) settled.add(payment.id);
  }
  for (const payment of funding) {
    const matches = receipts.filter((receipt) => compatible(payment, receipt));
    const receipt = matches[0];
    if (
      matches.length !== 1 ||
      !receipt ||
      funding.some((other) => other.id !== payment.id && compatible(other, receipt))
    )
      continue;
    settled.add(payment.id);
    settled.add(receipt.id);
    pairs.push({ payment: payment.id, receipt: receipt.id });
  }
  return { settled, pairs };
}

/** A bank can send one payment twice under a new id, a day or so apart. */
const repeatDays = 3;

/**
 * Card payments a bank sent twice: the same account, payee and amount within three days of a
 * payment that is already settled, when the card shows no second one arriving. A real second
 * payment brings its own receipt, which settles it before this is asked.
 */
export function repeatedCardPaymentIds(
  rows: readonly (CardPaymentRow & { merchant?: string | null })[],
  settled: (id: string) => boolean,
) {
  const payments = rows.filter(
    (row) => !row.pending && row.direction !== "income" && isCreditCardPaymentMovement(row, true),
  );
  const paid = rows.filter((row) => !row.pending && settled(row.id));
  return new Set(
    payments.flatMap((row) =>
      !settled(row.id) &&
      row.merchant &&
      paid.some(
        (twin) =>
          twin.accountId === row.accountId &&
          twin.amount === row.amount &&
          twin.currencyCode === row.currencyCode &&
          twin.merchant === row.merchant &&
          twin.providerCategoryDetailed === row.providerCategoryDetailed &&
          Math.abs(dayNumber(twin.transactionDate) - dayNumber(row.transactionDate)) <= repeatDays,
      )
        ? [row.id]
        : [],
    ),
  );
}

/** Whether every payment can have a receipt of its own. */
function settlesEach(payments: ReadonlySet<string>, reaches: ReadonlyMap<string, Set<string>>) {
  const owner = new Map<string, string>();
  const claim = (payment: string, tried: Set<string>): boolean =>
    [...(reaches.get(payment) ?? [])].some((receipt) => {
      if (tried.has(receipt)) return false;
      tried.add(receipt);
      const held = owner.get(receipt);
      if (held !== undefined && !claim(held, tried)) return false;
      owner.set(receipt, payment);
      return true;
    });
  return [...payments].every((payment) => claim(payment, new Set()));
}

/** Ids of the rows `settleCardPayments` found, for readers that only leave them out. */
export const settledCardPaymentIds = (...input: Parameters<typeof settleCardPayments>) =>
  settleCardPayments(...input).settled;
