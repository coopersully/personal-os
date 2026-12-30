import { dayNumber } from "@personal-os/domain";

type InternalTransferRow = {
  accountId: string;
  amount: number;
  currencyCode?: string | null;
  direction: string;
  id: string;
  merchant: string;
  pending?: boolean;
  providerCategory?: string | null;
  providerDirection?: string | null;
  transactionDate: string;
};

/** How a bank words a move between two of its own accounts, such as "To Holiday Vault". */
const ownAccountWording = /\b(?:to|from)\b.*\b(?:vault|savings|checking)\b|^round-?up\b/i;
const direction = (row: InternalTransferRow) => row.providerDirection ?? row.direction;

/**
 * Money moved between two accounts at one bank connection. Both sides must say so in the bank's
 * own words, and each side must be the only one that fits the other. Anything less stays a question.
 */
export function internalTransferPairs(
  rows: readonly InternalTransferRow[],
  connectionOf: (accountId: string) => string | null | undefined,
  windowDays = 2,
): { sent: string; received: string }[] {
  const moves = rows.filter(
    (row) =>
      !row.pending &&
      row.currencyCode &&
      /^TRANSFER_(?:IN|OUT)$/.test(row.providerCategory ?? "") &&
      ownAccountWording.test(row.merchant),
  );
  const fits = (sent: InternalTransferRow, received: InternalTransferRow) => {
    const connection = connectionOf(sent.accountId);
    return (
      !!connection &&
      connection === connectionOf(received.accountId) &&
      sent.accountId !== received.accountId &&
      sent.amount === received.amount &&
      sent.currencyCode === received.currencyCode &&
      Math.abs(dayNumber(sent.transactionDate) - dayNumber(received.transactionDate)) <= windowDays
    );
  };
  const out = moves.filter((row) => direction(row) === "expense");
  const into = moves.filter((row) => direction(row) === "income");
  return out.flatMap((sent) => {
    const [received, ...others] = into.filter((row) => fits(sent, row));
    return received && !others.length && out.filter((row) => fits(row, received)).length === 1
      ? [{ sent: sent.id, received: received.id }]
      : [];
  });
}
