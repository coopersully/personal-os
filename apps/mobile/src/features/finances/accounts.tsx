import {
  type FinanceAccount,
  type FinanceAccountStructure,
  financeAccountFeedsSpending,
  financeGlanceMoneyWords,
} from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { type ComponentProps, type ReactNode, useState } from "react";
import { View } from "react-native";
import { ConnectionAlert } from "../../components/connection-alert";
import { MoreOptions } from "../../components/forms/more-options";
import { useWorkspaceHeader } from "../../components/header-page";
import type { IconName } from "../../components/icons";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { byDisplayName } from "../../lib/display-order";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import { useAccountHold } from "./account-actions";
import { accountKindLabel, accountStructure } from "./account-kind";
import { CashBlocks } from "./accounts-picture";
import { BalanceAttention, balancesFor } from "./balances";
import { ConnectBank, useBankLink } from "./bank-link";
import { csvFed } from "./csv-import";
import { useFinanceRead } from "./data";
import { DroppedAccounts, droppedAccounts } from "./dropped-account";
import { InstitutionLogo } from "./institution-logo";
import { useManualCreation, useManualCreationRead } from "./manual-creation";
import { wholeMoney } from "./money-pictures";
import { openMonths } from "./months-data";
import { trackingStopped } from "./mutations";
import { cashPicture, lastKnownBalance, netWorthPicture, ownedBalance } from "./net-worth";
import { canLinkBank } from "./plaid-link";
import { formatMoney } from "./presentation";
import {
  IconTile,
  iconTone,
  moneyTone,
  namedIcon,
  SheetRow,
  SheetRows,
  SheetSection,
} from "./sheet";
import {
  Card,
  Copy,
  FinanceFloatingAdd,
  FinanceRow,
  FinanceScreen,
  financeReads,
  ReadState,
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

type AccountTab = "Cash" | "Investments" | "Debt" | "Other";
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

type HeldAccount = { account: FinanceAccount; canAdd: boolean };
function AccountRow({ account, canAdd, ...row }: HeldAccount & ComponentProps<typeof FinanceRow>) {
  return <FinanceRow {...row} hold={useAccountHold(account, canAdd)} />;
}
function AccountSheetRow({
  account,
  canAdd,
  ...row
}: HeldAccount & ComponentProps<typeof SheetRow>) {
  return <SheetRow {...row} hold={useAccountHold(account, canAdd)} />;
}

function AccountRows({
  accounts,
  structure,
}: {
  accounts: readonly FinanceAccount[];
  structure: Map<string, FinanceAccountStructure>;
}) {
  const { canAddTransaction } = useManualCreationRead();
  return (
    <Card rows>
      {accounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          canAdd={canAddTransaction}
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

/** The accounts in use, then the old copies nohmi stopped following, one tap away. */
function InUseFirst({
  accounts,
  open,
  children,
}: {
  accounts: readonly FinanceAccount[];
  open: boolean;
  children: (accounts: readonly FinanceAccount[]) => ReactNode;
}) {
  const inUse = accounts.filter((account) => !trackingStopped(account));
  const stopped = accounts.filter(trackingStopped);
  return (
    <>
      {!!inUse.length && children(inUse)}
      {!!stopped.length && (
        <MoreOptions label={`Not tracked (${stopped.length})`} open={open || !inUse.length}>
          {children(stopped)}
        </MoreOptions>
      )}
    </>
  );
}

function useAccountTab() {
  const [tab, setTab] = useState<AccountTab>("Cash");
  const { accountSearch = "" } = useLocalSearchParams<{ accountSearch?: string }>();
  const search = accountSearch.trim();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const all = query.data?.accounts ?? [];
  const visible = byDisplayName(
    all.filter(
      (account) =>
        account.kind === tabKind[tab] &&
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
  const { tab, setTab, search, query, visible, options, empty, structure } = useAccountTab();
  return (
    <FinanceScreen title="Accounts" tabBar>
      <ConnectionAlert workspace="finances" />
      <Segments value={tab} options={options} onChange={setTab} />
      <ReadState query={query}>
        {empty || (
          <InUseFirst key={tab} accounts={visible} open={!!search}>
            {(accounts) => <AccountRows accounts={accounts} structure={structure} />}
          </InUseFirst>
        )}
      </ReadState>
      <ConnectBank />
      {canAddAccount && <View style={{ height: 80 }} />}
    </FinanceScreen>
  );
}

const roleTile = {
  savings: { icon: "shield", tone: moneyTone.leaf },
  vault: { icon: "shield", tone: moneyTone.leaf },
  checking: { icon: "wallet", tone: moneyTone.green },
  investment: { icon: "categorySparkles", tone: moneyTone.teal },
  retirement: { icon: "plant", tone: moneyTone.teal },
  credit_card: { icon: "receipt", tone: moneyTone.gray },
  loan: { icon: "receipt", tone: moneyTone.gray },
  other: { icon: "wallet", tone: moneyTone.green },
} as const satisfies Record<string, { icon: IconName; tone: string }>;
const roleByKind = {
  cash: "checking",
  investment: "investment",
  debt: "loan",
  other: "other",
} as const;
/** Names that only say what kind of account it is, so its role picks the icon. */
const plainName =
  /\b(checking|savings|card|brokerage|account|bank|cash|investment|loan|ira|401)\b/i;

export function useAccountTile(structure: Map<string, FinanceAccountStructure>) {
  const looks = useLooks();
  return (account: FinanceAccount): { icon: IconName; tone: string } => {
    const look = looks("finance_account", account.id);
    const role = roleTile[structure.get(account.id)?.role ?? roleByKind[account.kind]];
    if (look.icon) return { icon: lookIcon(look, "", role.icon), tone: look.color ?? role.tone };
    const icon = plainName.test(account.name) ? role.icon : namedIcon(account.name, role.icon);
    return { icon, tone: look.color ?? (icon === role.icon ? role.tone : iconTone(icon)) };
  };
}

/** Whole units, with a debt below zero. The account's own page has the cents. */
const rowMoney = (account: FinanceAccount) =>
  account.balance == null
    ? accountValue(account)
    : wholeMoney(
        account.kind === "debt" ? -account.balance : account.balance,
        account.currencyCode,
      );

/** When the bank last answered, or whatever is wrong instead. */
function freshness(account: FinanceAccount) {
  const state = accountState(account);
  if (!account.lastSyncedAt || !state.startsWith("Updated")) return state;
  const at = new Date(account.lastSyncedAt);
  return at.toDateString() === new Date().toDateString()
    ? at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
const rowDetail = (account: FinanceAccount) =>
  [account.institution, freshness(account), account.includeInPlanning ? null : "Not in your totals"]
    .filter(Boolean)
    .join(" · ");

const kindOrder = ["cash", "investment", "other", "debt"];
/** Spending money first, then savings and investments, and what is owed last. */
function byKind(
  accounts: readonly FinanceAccount[],
  structure: Map<string, FinanceAccountStructure>,
) {
  const rank = (account: FinanceAccount) =>
    kindOrder.indexOf(account.kind) * 2 +
    (account.kind === "cash" && structure.get(account.id)?.role !== "checking" ? 1 : 0);
  return byDisplayName(accounts, (account) => account.name).sort((a, b) => rank(a) - rank(b));
}

function AccountsSheet({ accounts }: { accounts: readonly FinanceAccount[] }) {
  const structure = accountStructure(accounts);
  const tile = useAccountTile(structure);
  const { canAddTransaction } = useManualCreationRead();
  return (
    <SheetRows>
      {byKind(accounts, structure).map((account) => (
        <AccountSheetRow
          key={account.id}
          account={account}
          canAdd={canAddTransaction}
          title={account.name}
          detail={rowDetail(account)}
          value={rowMoney(account)}
          leading={<IconTile {...tile(account)} />}
          onPress={() => openAccount(account.id)}
        />
      ))}
    </SheetRows>
  );
}

/** Accounts on iPhone: net worth over time, then every account, with Connect beside the heading. */
function AccountsPicturePage({ canAddAccount }: { canAddAccount: boolean }) {
  useFinancePageRefresh("Accounts");
  const { accountSearch = "" } = useLocalSearchParams<{ accountSearch?: string }>();
  const search = accountSearch.trim().toLowerCase();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const history = useFinanceRead(["balance-history"], (api) => api.getFinanceBalanceHistory());
  const link = useBankLink();
  const all = query.data?.accounts ?? [];
  const visible = all.filter((account) =>
    `${account.name} ${account.institution}`.toLowerCase().includes(search),
  );
  const dropped = droppedAccounts(all);
  const byHand = () => router.push("/finance-account-edit");
  const connect = canLinkBank();
  useWorkspaceHeader({
    menu: [
      {
        id: "cash",
        label: "Cash",
        icon: "wallet",
        onPress: () => router.setParams({ view: "Cash" }),
      },
      {
        id: "months",
        label: "By month",
        icon: "calendar",
        onPress: () => openMonths({ view: "worth" }),
      },
      {
        id: "wealth",
        label: "What you own and owe",
        icon: "finances",
        onPress: () => router.navigate({ pathname: "/finances/plan", params: { view: "Wealth" } }),
      },
      ...(canAddAccount
        ? [{ id: "add", label: "Add account by hand", icon: "add" as const, onPress: byHand }]
        : []),
    ],
  });
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={netWorthPicture(query.data, query.isError, history.data)}
    >
      <ConnectionAlert workspace="finances" />
      {dropped[0] ? (
        <DroppedAccounts
          accounts={dropped}
          lastBalance={(account) => lastKnownBalance(account, history.data)}
        />
      ) : (
        !!all.length &&
        !!query.data &&
        !!balancesFor(query.data).netWorth.issues.length && <BalanceAttention data={query.data} />
      )}
      <SheetSection
        title="Accounts"
        action={
          connect
            ? {
                label: "Connect",
                accessibilityLabel: "Connect a bank or card with Plaid",
                onPress: () => {
                  if (!link.pending) void link.start();
                },
              }
            : canAddAccount
              ? { label: "Add", accessibilityLabel: "Add account", onPress: byHand }
              : undefined
        }
      >
        <ReadState query={query}>
          {visible.length ? (
            <InUseFirst accounts={visible} open={!!search}>
              {(accounts) => <AccountsSheet accounts={accounts} />}
            </InUseFirst>
          ) : (
            <Copy secondary>
              {search ? "No matching accounts." : "Connect a bank and your accounts show up here."}
            </Copy>
          )}
        </ReadState>
      </SheetSection>
      <SettingsAccentProvider workspace="finances">
        <ConnectBank connect={false} />
      </SettingsAccentProvider>
    </PictureScreen>
  );
}

/** Where the cash is: one block per account, as tall as its share. */
function CashPicturePage() {
  useFinancePageRefresh("Accounts");
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const plan = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const glance = useFinanceRead(["glance"], (api) => api.getFinanceGlance());
  const back = () => router.setParams({ view: "" });
  useWorkspaceHeader({
    detail: { title: "", onBack: back },
    menu: [{ id: "accounts", label: "All accounts", icon: "finances", onPress: back }],
  });
  const accounts = (query.data?.accounts ?? []).filter((account) => account.kind === "cash");
  const structure = accountStructure(query.data?.accounts ?? []);
  const tile = useAccountTile(structure);
  const spending = accounts.filter(
    (account) => account.includeInPlanning && financeAccountFeedsSpending(account),
  );
  const left = glance.data?.leftToSpend?.amountCents;
  const total = accounts.reduce(
    (sum, account) =>
      sum + (account.includeInPlanning ? Math.max(0, ownedBalance(account) ?? 0) : 0),
    0,
  );
  const detail = (account: FinanceAccount) => {
    // Left after bills is one number for all spending money, so only a lone account can claim it.
    if (spending.length === 1 && spending[0]?.id === account.id && left !== undefined && left >= 0)
      return `${financeGlanceMoneyWords(left, glance.data?.currencyCode ?? null, "down")} left after bills`;
    const part = account.includeInPlanning ? (ownedBalance(account) ?? 0) / total : 0;
    return [
      part > 0 && part < 1
        ? `${part < 0.01 ? "Under 1" : Math.round(part * 100)}% of your cash`
        : null,
      rowDetail(account),
    ]
      .filter(Boolean)
      .join(" · ");
  };
  return (
    <PictureScreen
      refreshScope={financeReads}
      picture={cashPicture(query.data, query.isError, plan.data?.data)}
    >
      <ReadState query={query}>
        {!accounts.length ? (
          <Copy secondary>No cash accounts yet.</Copy>
        ) : new Set(accounts.map((account) => account.currencyCode)).size === 1 ? (
          <CashBlocks
            onOpen={openAccount}
            blocks={accounts.map((account) => ({
              id: account.id,
              name: account.name,
              detail: detail(account),
              // An account left out of planning is not part of the total, so it has no share of it.
              amount: account.includeInPlanning ? ownedBalance(account) : null,
              value: rowMoney(account),
              icon: tile(account).icon,
            }))}
          />
        ) : (
          // Two currencies have no common scale to draw.
          <AccountsSheet accounts={accounts} />
        )}
      </ReadState>
    </PictureScreen>
  );
}

function AccountsPicture({ canAddAccount }: { canAddAccount: boolean }) {
  const { view } = useLocalSearchParams<{ view?: string }>();
  return view === "Cash" ? (
    <CashPicturePage />
  ) : (
    <AccountsPicturePage canAddAccount={canAddAccount} />
  );
}

export function FinanceAccountsScreen() {
  const { canAddAccount } = useManualCreation();
  if (hasPictures) return <AccountsPicture canAddAccount={canAddAccount} />;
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
