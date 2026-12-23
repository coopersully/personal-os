import type { FinanceAccount } from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Action, Actions } from "../../components/forms/form-rows";
import { byDisplayName } from "../../lib/display-order";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import { accountKindLabel, accountStructure } from "./account-kind";
import { ConnectBank, useBankLink } from "./bank-link";
import { csvFed } from "./csv-import";
import { useFinanceRead } from "./data";
import { droppedAccounts } from "./dropped-account";
import { InstitutionLogo } from "./institution-logo";
import { useManualCreation } from "./manual-creation";
import { trackingStopped } from "./mutations";
import { canLinkBank } from "./plaid-link";
import { formatMoney } from "./presentation";
import {
  Card,
  Copy,
  FinanceFloatingAdd,
  FinanceRow,
  FinanceScreen,
  ReadState,
  Segments,
} from "./ui";

/** The bank's logo, unless the person chose an icon for this account. */
function AccountIcon({ account }: { account: FinanceAccount }) {
  const look = useLooks()("finance_account", account.id);
  return look.icon ? (
    <RecordIcon icon={lookIcon(look, account.name, "finances")} size={32} />
  ) : (
    <InstitutionLogo account={account} />
  );
}

function AccountList({ canAddAccount }: { canAddAccount: boolean }) {
  const [tab, setTab] = useState<"Cash" | "Investments" | "Debt" | "Other">("Cash");
  const { accountSearch = "" } = useLocalSearchParams<{ accountSearch?: string }>();
  const search = accountSearch.trim();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const accounts =
    query.data?.accounts.filter((account) =>
      `${account.name} ${account.institution}`.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const structure = accountStructure(query.data?.accounts ?? []);
  const kind = { Cash: "cash", Investments: "investment", Debt: "debt", Other: "other" }[tab];
  const visible = byDisplayName(
    accounts.filter((account) => account.kind === kind),
    (account) => account.name,
  );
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
            {visible.map((account) => (
              <FinanceRow
                key={account.id}
                title={account.name}
                subtitle={[
                  accountKindLabel(account, structure.get(account.id)),
                  account.institution,
                  account.accountMask ? `••${account.accountMask}` : null,
                  csvFed(account)
                    ? "CSV imports"
                    : account.synchronization?.failureCode === "plaid_account_history_gap"
                      ? "History needs checking"
                      : trackingStopped(account)
                        ? "Not tracked"
                        : droppedAccounts([account]).length
                          ? "Closed or reconnect?"
                          : account.status === "needs_reauth"
                            ? "Reconnect needed"
                            : account.status === "manual"
                              ? "Manual"
                              : account.lastSyncedAt
                                ? `Updated ${new Date(account.lastSyncedAt).toLocaleDateString()}`
                                : "Not synced",
                  !account.includeInPlanning ? "Excluded from planning" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                value={
                  csvFed(account) && account.balance == null
                    ? "Not set"
                    : formatMoney(account.balance, account.currencyCode)
                }
                leading={<AccountIcon account={account} />}
                onPress={() =>
                  router.push({ pathname: "/finance-account", params: { id: account.id } })
                }
              />
            ))}
          </Card>
        )}
      </ReadState>
      <ConnectBank />
      {canAddAccount && canLinkBank() && (
        <Actions inset={false}>
          <Action
            label="Add an account by hand"
            onPress={() => router.push("/finance-account-edit")}
          />
        </Actions>
      )}
      {canAddAccount && <View style={{ height: 80 }} />}
    </FinanceScreen>
  );
}
export function FinanceAccountsScreen() {
  const { canAddAccount } = useManualCreation();
  const link = useBankLink();
  // On iPhone, adding an account means signing in to the bank; the page offers the form instead.
  const bank = canLinkBank();
  return (
    <View style={{ flex: 1 }}>
      <AccountList canAddAccount={canAddAccount} />
      {canAddAccount && (
        <FinanceFloatingAdd
          label="Add account"
          onPress={() => (bank ? void link.start() : router.push("/finance-account-edit"))}
        />
      )}
    </View>
  );
}
