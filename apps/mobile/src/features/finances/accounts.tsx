import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { prototypeParameter } from "../prototype/parameters";
import { accountHealth, relativeAccountUpdate, useAccountClock } from "./account-presentation";
import { ConnectBank } from "./bank-link";
import { csvFed } from "./csv-import";
import { useFinanceRead } from "./data";
import { InstitutionLogo } from "./institution-logo";
import { financeLabel, formatMoney } from "./presentation";
import {
  Card,
  Copy,
  FinanceFloatingAdd,
  FinanceRow,
  FinanceScreen,
  ReadState,
  Segments,
} from "./ui";

function AccountList() {
  const now = useAccountClock();
  const [tab, setTab] = useState<"Cash" | "Investments" | "Debt" | "Other">(() => {
    const preview = prototypeParameter("accountTab");
    return preview === "Debt" || preview === "Investments" || preview === "Other"
      ? preview
      : "Cash";
  });

  const { accountSearch = "" } = useLocalSearchParams<{ accountSearch?: string }>();
  const search = accountSearch.trim();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const accounts =
    query.data?.accounts.filter((account) =>
      `${account.name} ${account.institution}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const kind = { Cash: "cash", Investments: "investment", Debt: "debt", Other: "other" }[tab];
  const visible = accounts.filter((account) => account.kind === kind);
  const options: ("Cash" | "Investments" | "Debt" | "Other")[] = ["Cash", "Investments", "Debt"];
  if (query.data?.accounts.some((account) => account.kind === "other") || tab === "Other")
    options.push("Other");
  return (
    <FinanceScreen title="Accounts" tabBar>
      <Segments value={tab} options={options} onChange={setTab} />
      <ReadState query={query}>
        {!visible.length && (
          <Card>
            <Copy secondary>
              {search
                ? "No matching accounts in this tab."
                : !query.data?.accounts.length
                  ? "No accounts yet. Connected and manual accounts will appear here."
                  : "No accounts in this category yet."}
            </Copy>
          </Card>
        )}
        {!!visible.length && (
          <Card rows>
            {visible.map((account) => {
              const health = accountHealth(account);
              return (
                <FinanceRow
                  key={account.id}
                  title={account.name}
                  subtitle={[
                    account.institution,
                    account.accountMask ? `••${account.accountMask}` : null,
                    csvFed(account)
                      ? "CSV imports"
                      : account.provider !== "plaid"
                        ? financeLabel(account.provider)
                        : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  status={[
                    !csvFed(account) && health.tone ? health.label : null,
                    !csvFed(account) && account.lastSyncedAt
                      ? `Updated ${relativeAccountUpdate(account.lastSyncedAt, now)}`
                      : csvFed(account) || health.tone || account.status === "manual"
                        ? null
                        : "Not synced",
                    !account.includeInPlanning ? "Excluded from planning" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  statusTone={csvFed(account) ? undefined : health.tone}
                  value={
                    csvFed(account) && account.balance == null
                      ? "Not set"
                      : formatMoney(account.balance, account.currencyCode)
                  }
                  leading={<InstitutionLogo account={account} />}
                  onPress={() =>
                    router.push({ pathname: "/finance-account", params: { id: account.id } })
                  }
                />
              );
            })}
          </Card>
        )}
      </ReadState>
      <ConnectBank />
      <View style={{ height: 80 }} />
    </FinanceScreen>
  );
}
export function FinanceAccountsScreen() {
  return (
    <View style={{ flex: 1 }}>
      <AccountList />
      <FinanceFloatingAdd
        label="Add account"
        onPress={() => router.push("/finance-account-edit")}
      />
    </View>
  );
}
