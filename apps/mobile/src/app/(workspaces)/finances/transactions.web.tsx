import { Redirect, useLocalSearchParams } from "expo-router";
import { FinanceTransactionDetail } from "../../../features/finances/details";

/**
 * The canonical transaction link in the browser keeps its address, so a reload reopens the same
 * transaction. The dispatch guard sends the ledger (no `transactionId`) to the compatibility
 * renderer, so the redirect only covers a direct render without one.
 */
export default function FinanceTransactionLink() {
  const { transactionId } = useLocalSearchParams<{ transactionId?: string }>();
  return transactionId ? (
    <FinanceTransactionDetail key={transactionId} id={transactionId} />
  ) : (
    <Redirect href={{ pathname: "/finances/spending", params: { mode: "Transactions" } }} />
  );
}
