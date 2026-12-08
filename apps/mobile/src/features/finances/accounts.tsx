import type { FinanceAccount, FinanceAccountList } from "@personal-os/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { balanceHint, balancesFor } from "./balances";
import { useBankLink } from "./bank-link";
import { csvFed } from "./csv-import";
import { useFinanceRead } from "./data";
import { InstitutionLogo } from "./institution-logo";
import { QuestionPreview } from "./needs-you";
import { EmptyRegion, Heading } from "./pieces";
import { canLinkBank } from "./plaid-link";
import { formatMoney } from "./presentation";
import { Card, FinanceFloatingAdd, FinanceRow, FinanceScreen, ReadState, Segments } from "./ui";

type Tab = "All" | "Cash" | "Investments" | "Debt" | "Other";
const kinds = { Cash: "cash", Investments: "investment", Debt: "debt", Other: "other" } as const;
const groups = ["Cash", "Investments", "Debt", "Other"] as const;

/** What a row says under the account's name: only what its name and balance do not. */
function accountNote(account: FinanceAccount, all: readonly FinanceAccount[]) {
  const sameName = all.some((other) => other.id !== account.id && other.name === account.name);
  return (
    [
      account.institution,
      sameName && account.accountMask ? `••${account.accountMask}` : null,
      csvFed(account)
        ? "CSV imports"
        : account.status === "needs_reauth"
          ? "Reconnect needed"
          : account.status === "manual"
            ? "Manual"
            : null,
      !account.includeInPlanning ? "Not counted" : null,
    ]
      .filter(Boolean)
      .join(" · ") || undefined
  );
}

function AccountRows({
  accounts,
  all,
}: {
  accounts: readonly FinanceAccount[];
  all: readonly FinanceAccount[];
}) {
  return (
    <Card rows>
      {accounts.map((account) => (
        <FinanceRow
          key={account.id}
          title={account.name}
          subtitle={accountNote(account, all)}
          value={
            csvFed(account) && account.balance == null
              ? "Not set"
              : formatMoney(account.balance, account.currencyCode)
          }
          valueTone={account.status === "needs_reauth" ? "attention" : undefined}
          leading={<InstitutionLogo account={account} />}
          onPress={() => router.push({ pathname: "/finance-account", params: { id: account.id } })}
        />
      ))}
    </Card>
  );
}

/** Net worth with the parts it is made of, each part named beside its share. */
function NetWorth({ data }: { data: FinanceAccountList }) {
  const t = useTheme();
  const balances = balancesFor(data);
  const parts = [
    {
      label: "Investments",
      amount: balances.investments.amount,
      color: workspaceColor(t, "finances"),
    },
    { label: "Cash", amount: balances.cash.amount, color: t.information },
    { label: "Other", amount: balances.otherAssets.amount, color: t.secondary },
    { label: "Debt", amount: balances.debt.amount, color: t.destructive },
  ].flatMap((part) =>
    part.amount == null || !Number.isFinite(part.amount) || part.amount === 0
      ? []
      : [{ ...part, size: Math.abs(part.amount) }],
  );
  const known = balances.netWorth.amount != null;
  // Shares of a total nohmi cannot establish would name the wrong mix, so none are drawn.
  const total = known ? parts.reduce((sum, part) => sum + part.size, 0) : 0;
  return (
    <Card>
      <Text style={{ color: t.secondary, fontSize: 15 }}>Net worth</Text>
      <Text
        style={{ color: t.ink, fontSize: 30, fontWeight: "600", fontVariant: ["tabular-nums"] }}
      >
        {known
          ? formatMoney(balances.netWorth.amount, balances.netWorth.currency)
          : "Can’t tell yet"}
      </Text>
      {!known && (
        <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
          {balanceHint(balances.netWorth)}
        </Text>
      )}
      {total > 0 && (
        <>
          <View
            accessible
            accessibilityLabel={parts
              .map((part) => `${part.label} ${Math.round((part.size / total) * 100)}%`)
              .join(", ")}
            style={{
              flexDirection: "row",
              height: 12,
              borderRadius: 6,
              overflow: "hidden",
              gap: 2,
            }}
          >
            {parts.map((part) => (
              <View
                key={part.label}
                style={{
                  flexGrow: part.size,
                  flexBasis: 0,
                  minWidth: 4,
                  backgroundColor: part.color,
                }}
              />
            ))}
          </View>
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg, rowGap: 4 }}
          >
            {parts.map((part) => (
              <View key={part.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View
                  style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: part.color }}
                />
                <Text style={{ color: t.secondary, fontSize: 14 }}>
                  {`${part.label} ${Math.max(1, Math.round((part.size / total) * 100))}%`}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </Card>
  );
}

/** Accounts that look like copies of one another, asked about the way any decision is. */
function Duplicates({ data }: { data: FinanceAccountList }) {
  const issue = balancesFor(data).netWorth.issues.find((item) => item.reason === "duplicate");
  const copies = data.accounts.filter((account) => issue?.accountIds.includes(account.id));
  const first = copies[0];
  if (!first) return null;
  return (
    <>
      <Heading title="Needs you" count={1} />
      <QuestionPreview
        title={first.name}
        question={`Are these ${copies.length} accounts the same one?`}
        detail={[...new Set(copies.map((account) => account.name))].join(", ")}
        onPress={() =>
          router.push({ pathname: "/finance-account-duplicate", params: { id: first.id } })
        }
      />
    </>
  );
}

function AccountList() {
  const [tab, setTab] = useState<Tab>("All");
  const { accountSearch = "" } = useLocalSearchParams<{ accountSearch?: string }>();
  const search = accountSearch.trim().toLowerCase();
  const query = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const all = query.data?.accounts ?? [];
  const matching = all.filter((account) =>
    `${account.name} ${account.institution}`.toLowerCase().includes(search),
  );
  const of = (group: (typeof groups)[number]) =>
    matching.filter((account) => account.kind === kinds[group]);
  const options: Tab[] = ["All", "Cash", "Investments", "Debt"];
  if (all.some((account) => account.kind === "other") || tab === "Other") options.push("Other");
  const shown = tab === "All" ? groups.filter((group) => of(group).length) : [tab];
  const visible = shown.flatMap((group) => of(group));
  return (
    <FinanceScreen title="Accounts" tabBar>
      <Segments value={tab} options={options} onChange={setTab} />
      <ReadState query={query}>
        {tab === "All" && !search && query.data && all.length > 0 && (
          <>
            <NetWorth data={query.data} />
            <Duplicates data={query.data} />
          </>
        )}
        {!visible.length && (
          <EmptyRegion>
            {search
              ? "No matching accounts."
              : !all.length
                ? "No accounts yet. Tap Add account to connect your bank."
                : "No accounts here yet."}
          </EmptyRegion>
        )}
        {shown.map((group) =>
          of(group).length ? (
            <View key={group} style={{ gap: spacing.sm }}>
              {tab === "All" && <Heading title={group} />}
              <AccountRows accounts={of(group)} all={all} />
            </View>
          ) : null,
        )}
      </ReadState>
      <View style={{ height: 80 }} />
    </FinanceScreen>
  );
}
export function FinanceAccountsScreen() {
  const link = useBankLink();
  return (
    <View style={{ flex: 1 }}>
      <AccountList />
      {/* Accounts are connected through Plaid; typing one in is only for builds without it. */}
      <FinanceFloatingAdd
        label="Add account"
        disabled={link.pending}
        onPress={() => (canLinkBank() ? void link.start() : router.push("/finance-account-edit"))}
      />
    </View>
  );
}
