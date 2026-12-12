export type ReimbursementCreditCandidate = {
  matchedAmount: number;
  reimbursementIds: string[];
  remainingAmount: number;
  transactionId: string;
};

/** One conservative selector for list, status, and maintenance. */
export function selectPlausibleReimbursementCredits(input: {
  compatible?: (allocationId: string, creditId: string) => boolean;
  credits: Array<{
    amount: number;
    category: string | null;
    date: string;
    id: string;
    merchant: string;
    pending: boolean;
  }>;
  matches: Array<{ amount: number; creditTransactionId: string; reimbursementId: string }>;
  reimbursements: Array<{
    id: string;
    allocationId?: string;
    createdAt: Date;
    dueDate: string | null;
    expectedAmount: number;
    payer: string | null;
    receivedAmount: number;
    status: string;
  }>;
}): ReimbursementCreditCandidate[] {
  const matched = new Map<string, number>();
  const paired = new Set<string>();
  for (const match of input.matches) {
    paired.add(`${match.creditTransactionId}:${match.reimbursementId}`);
    matched.set(
      match.creditTransactionId,
      (matched.get(match.creditTransactionId) ?? 0) + match.amount,
    );
  }
  const open = input.reimbursements.filter(
    (item) =>
      item.status !== "cancelled" &&
      item.status !== "received" &&
      item.expectedAmount > item.receivedAmount,
  );
  return input.credits.flatMap((credit) => {
    const matchedAmount = matched.get(credit.id) ?? 0;
    const remainingAmount = credit.amount - matchedAmount;
    if (
      remainingAmount <= 0 ||
      credit.pending ||
      credit.category === "TRANSFER_IN" ||
      credit.category === "TRANSFER_OUT" ||
      credit.category?.toUpperCase() === "INCOME" ||
      /\b(?:salary|payroll|paycheck|refund|chargeback)\b/i.test(credit.merchant) ||
      !/\b(?:venmo|paypal|zelle|cash ?app|reimburs|repay|split)\b/i.test(credit.merchant)
    )
      return [];
    const plausible = open.filter((item) => {
      // Any residual can settle another claim. The existing pair can
      // only be changed through an explicit unmatch.
      if (paired.has(`${credit.id}:${item.id}`)) return false;
      if (
        input.compatible &&
        (!item.allocationId || !input.compatible(item.allocationId, credit.id))
      )
        return false;
      const anchor = item.dueDate ?? item.createdAt.toISOString().slice(0, 10);
      const distance = Math.abs(
        new Date(`${credit.date}T00:00:00Z`).getTime() - new Date(`${anchor}T00:00:00Z`).getTime(),
      );
      const payer = item.payer?.toLocaleLowerCase();
      return (
        distance <= 45 * 86_400_000 &&
        (Boolean(payer && credit.merchant.toLocaleLowerCase().includes(payer)) ||
          remainingAmount <= item.expectedAmount - item.receivedAmount)
      );
    });
    return plausible.length
      ? [
          {
            matchedAmount,
            remainingAmount,
            transactionId: credit.id,
            reimbursementIds: plausible.map((row) => row.id).sort(),
          },
        ]
      : [];
  });
}
