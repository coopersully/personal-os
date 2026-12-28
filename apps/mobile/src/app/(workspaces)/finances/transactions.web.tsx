import { useRendererLocation, useRendererNavigate } from "@personal-os/web/renderer";
import { Pressable, Text, View } from "react-native";
import { HeaderRoom } from "../../../components/header-room";
import { FinanceTransactionDetail } from "../../../features/finances/details";
import { FinanceLedger } from "../../../features/finances/ledger";
import { defaultLedger, ledgerHref, readLedger } from "../../../features/finances/ledger-url";
import { useTheme } from "../../../theme";

/**
 * The browser ledger and its transaction link (inventory A-F8, NOH-155). The address is the
 * state, so a reload reopens the same filtered ledger or the same transaction. A transaction
 * opens over the ledger it came from; closing it returns to that ledger with its filters. The
 * dispatch guard sends every shape `readLedger` cannot honor to the compatibility renderer, so
 * the default ledger only covers a direct render of such a shape.
 */
export default function FinanceTransactionsRoute() {
  const { search } = useRendererLocation();
  const navigate = useRendererNavigate();
  const theme = useTheme();
  const ledger = readLedger(search) ?? defaultLedger;
  const transactionId = new URLSearchParams(search).get("transactionId");
  if (transactionId)
    return (
      <View style={{ flex: 1 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to transactions"
          // Replace the detail entry, so browser Back does not reopen it.
          onPress={() =>
            navigate(ledgerHref({ ...ledger, transactionId: undefined }), { replace: true })
          }
          style={{ padding: 12, minHeight: 44 }}
        >
          <Text style={{ color: theme.ink }}>Back to transactions</Text>
        </Pressable>
        {/* The page starts below this button, so it must not reach up under the header. */}
        <HeaderRoom value={0}>
          <FinanceTransactionDetail key={transactionId} id={transactionId} />
        </HeaderRoom>
      </View>
    );
  return <FinanceLedger ledger={ledger} navigate={navigate} />;
}
