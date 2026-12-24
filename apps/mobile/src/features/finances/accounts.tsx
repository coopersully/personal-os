import type { FinanceAccount, FinanceAccountStructure } from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Action } from "../../components/forms/form-rows";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { byDisplayName } from "../../lib/display-order";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import { accountKindLabel, accountStructure } from "./account-kind";
import { CashBlocks } from "./accounts-picture";
import { BalanceAttention, balancesFor } from "./balances";
import { ConnectBank, useBankLink } from "./bank-link";
import { csvFed } from "./csv-import";
import { useFinanceRead } from "./data";
import { DroppedAccountQuestion, droppedAccounts } from "./dropped-account";
import { InstitutionLogo } from "./institution-logo";
import { useManualCreation } from "./manual-creation";
import { trackingStopped } from "./mutations";
import { cashPicture, netWorthPicture, ownedBalance } from "./net-worth";
import { canLinkBank } from "./plaid-link";
import { formatMoney } from "./presentation";
import {
  Card,
  Copy,
  FinanceFloatingAdd,
  FinanceRow,
  FinanceScreen,
  financeReads,
  ReadState,
  Section,
  Segments,
  useFinancePageRefresh,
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

type AccountTab = "All" | "Cash" | "Investments" | "Debt" | "Other";
const tabKind = { Cash: "cash", Investments: "investment", Debt: "debt", Other: "other" } as const;

/** Where the balance comes from and anything wrong with it. */
function accountState(account: FinanceAccount) {
  if (csvFed(account)) return "CSV imports";
  if (account.synchronization?.failureCode === "plaid_account_history_gap")
    return "History needs checking";
  if (trackingStopped(account)) return "Not tracked";
  if (droppedAccounts([account]).length) return "Closed or reconnect?";
  if (account.status === "needs_reauth") return "Reconnect needed";
  if (account.status === "manual") return "Manual";
  return account.lastSyncedAt
    ? `Updated ${new Date(account.lastSyncedAt).toLocaleDateString()}`
    : "Not synced";
}
const accountDetail = (account: FinanceAccount, kind: string | null) =>
  [
    kind,
    account.institution,
    account.accountMask ? `••${account.accountMask}` : null,
    accountState(account),
    !account.includeInPlanning ? "Excluded from planning" : null,
  ]
    .filter(Boolean)
    .join(" · ");
const accountValue = (account: FinanceAccount) =>
  csvFed(account) && account.balance == null
    ? "Not set"
    : formatMoney(account.balance, account.currencyCode);
const openAccount = (id: string) => router.push({ pathname: "/finance-account", params: { id } });

function AccountRows({
  accounts,
  structure,
}: {
  accounts: readonly FinanceAccount[];
  structure: Map<string, FinanceAccountStructure>;
}) {
  return (
    <Card rows>
      {accounts.map((account) => (
        <FinanceRow
          key={account.id}
          title={account.name}
          subtitle={accountDetail(account, accountKindLabel(account, structure.get(account.id)))}
          value={accountValue(account)}
          leading={<AccountIcon account={account} />}
          onPress={() => openAccount(account.id)}
        />
      ))}
    </Card>
  );
}

function useAccountTab(initial: AccountTab) {
  const [tab, setTab] = useState<AccountTab>(initial);
  const { accountSearch = "" } = useLocalSearchParams<{ accountSearch?: string }>();
  const search = accountSearch.trim();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const all = query.data?.accounts ?? [];
  const visible = byDisplayName(
    all.filter(
      (account) =>
        (tab === "All" || account.kind === tabKind[tab]) &&
        `${account.name} ${account.institution}`.toLowerCase().includes(search.toLowerCase()),
    ),
    (account) => account.name,
  );
  const options: AccountTab[] = ["Cash", "Investments", "Debt"];
  if (all.some((account) => account.kind === "other") || tab === "Other") options.push("Other");
  const empty = !visible.length && (
    <Card>
      <Copy secondary>
        {search
          ? "No matching accounts in this tab."
          : !all.length
            ? "No accounts yet. Connected and manual accounts will appear here."
            : "No accounts in this category yet."}
      </Copy>
    </Card>
  );
  return { tab, setTab, search, query, visible, options, empty, structure: accountStructure(all) };
}

function AccountList({ canAddAccount }: { canAddAccount: boolean }) {
  const { tab, setTab, query, visible, options, empty, structure } = useAccountTab("Cash");
  return (
    <FinanceScreen title="Accounts" tabBar>
      <Segments value={tab} options={options} onChange={setTab} />
      <ReadState query={query}>
        {empty || <AccountRows accounts={visible} structure={structure} />}
      </ReadState>
      <ConnectBank />
      {canAddAccount && <View style={{ height: 80 }} />}
    </FinanceScreen>
  );
}

/** Each cash account as a block, when their balances can share one scale. */
function Blocks({ accounts }: { accounts: readonly FinanceAccount[] }) {
  return (
    <CashBlocks
      onOpen={openAccount}
      blocks={accounts.map((account) => ({
        id: account.id,
        name: account.name,
        detail: accountDetail(account, null),
        // An account left out of planning is not part of the total, so it has no share of it.
        amount: account.includeInPlanning ? ownedBalance(account) : null,
        value: accountValue(account),
        leading: <AccountIcon account={account} />,
      }))}
    />
  );
}

/** Accounts on iPhone: what you have, drawn, then every account with a way to add one above it. */
function AccountsPicturePage({ canAddAccount }: { canAddAccount: boolean }) {
  useFinancePageRefresh("Accounts");
  const { tab, setTab, search, query, visible, options, empty, structure } = useAccountTab("All");
  const link = useBankLink();
  const cash = tab === "Cash";
  const plan = useFinanceRead(["budget"], (api) => api.getFinanceBudget(), cash);
  const dropped = droppedAccounts(query.data?.accounts);
  const byHand = () => router.push("/finance-account-edit");
  const comparable = new Set(visible.map((account) => account.currencyCode)).size === 1;
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={
        cash
          ? cashPicture(query.data, query.isError, plan.data?.data)
          : netWorthPicture(query.data, query.isError)
      }
    >
      {dropped[0] ? (
        <DroppedAccountQuestion key={dropped[0].id} account={dropped[0]} waiting={dropped.length} />
      ) : (
        !!query.data?.accounts.length &&
        !!balancesFor(query.data).netWorth.issues.length && <BalanceAttention data={query.data} />
      )}
      <Section
        title="Accounts"
        action={
          (canLinkBank() || canAddAccount) && (
            <SettingsAccentProvider workspace="finances">
              {canLinkBank() ? (
                <Action
                  label="Connect"
                  accessibilityLabel="Connect a bank or card with Plaid"
                  disabled={link.pending}
                  onPress={() => void link.start()}
                />
              ) : (
                <Action label="Add" accessibilityLabel="Add account" onPress={byHand} />
              )}
            </SettingsAccentProvider>
          )
        }
      >
        <Segments value={tab} options={["All", ...options]} onChange={setTab} />
      </Section>
      <ReadState query={query}>
        {empty ||
          (cash && !search && comparable ? (
            <Blocks accounts={visible} />
          ) : (
            <AccountRows accounts={visible} structure={structure} />
          ))}
      </ReadState>
      <SettingsAccentProvider workspace="finances">
        <ConnectBank connect={false} />
      </SettingsAccentProvider>
      {canAddAccount && canLinkBank() && (
        <Card rows>
          <FinanceRow centered title="Add an account by hand" icon="add" onPress={byHand} />
        </Card>
      )}
    </PictureScreen>
  );
}

export function FinanceAccountsScreen() {
  const { canAddAccount } = useManualCreation();
  if (hasPictures) return <AccountsPicturePage canAddAccount={canAddAccount} />;
  return (
    <View style={{ flex: 1 }}>
      <AccountList canAddAccount={canAddAccount} />
      {canAddAccount && (
        <FinanceFloatingAdd
          label="Add account"
          onPress={() => router.push("/finance-account-edit")}
        />
      )}
    </View>
  );
}
