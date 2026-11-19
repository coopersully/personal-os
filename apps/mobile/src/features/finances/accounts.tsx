import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { prototypeParameter } from "../prototype/parameters";
import { accountHealth, relativeAccountUpdate, useAccountClock } from "./account-presentation";
import { useFinanceRead } from "./data";
import { InstitutionLogo } from "./institution-logo";
import { financeLabel, formatMoney } from "./presentation";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Segments } from "./ui";

export function FinanceAccountsScreen() {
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
    <FinanceScreen title="Accounts">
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
                    account.provider !== "plaid" ? financeLabel(account.provider) : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  status={[
                    health.tone ? health.label : null,
                    account.lastSyncedAt
                      ? `Updated ${relativeAccountUpdate(account.lastSyncedAt, now)}`
                      : health.tone || account.status === "manual"
                        ? null
                        : "Not synced",
                    !account.includeInPlanning ? "Excluded from planning" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  statusTone={health.tone}
                  value={formatMoney(account.balance, account.currencyCode)}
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
    </FinanceScreen>
  );
}
