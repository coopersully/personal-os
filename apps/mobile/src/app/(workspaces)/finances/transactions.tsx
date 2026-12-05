import { Redirect, useLocalSearchParams } from "expo-router";

/**
 * The canonical transaction link (`/finances/transactions?transactionId=`). The iPhone app opens
 * the transaction screen; without a transaction it opens the Spending transaction list.
 */
export default function FinanceTransactionLink() {
  const { transactionId } = useLocalSearchParams<{ transactionId?: string }>();
  return transactionId ? (
    <Redirect href={{ pathname: "/finance-transaction", params: { id: transactionId } }} />
  ) : (
    <Redirect href={{ pathname: "/finances/spending", params: { mode: "Transactions" } }} />
  );
}
