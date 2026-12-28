import {
  type FinanceAccount,
  type FinanceAccountList,
  type FinanceBalanceHistory,
  type FinanceBudgetVersion,
  financeOwnedBalanceCents,
} from "@personal-os/domain";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { accountStructure } from "./account-kind";
import { NetWorthLayers, netWorthArtHeight } from "./accounts-picture";
import { balanceHint, balancesFor, balanceTotal } from "./balances";
import { droppedAccounts } from "./dropped-account";
import { type LayerInput, planBands, wholeAmount, wholeMoney } from "./money-pictures";
import { netWorthChange, netWorthHistory } from "./net-worth-history";

/** The person's share of one balance, in dollars. */
export function ownedBalance(account: FinanceAccountList["accounts"][number]) {
  const cents = financeOwnedBalanceCents(
    account.balance == null ? null : Math.round(account.balance * 100),
    account.ownershipShare == null ? null : Math.round(account.ownershipShare * 10000),
  );
  return cents === null ? null : cents / 100;
}

const waiting = (failed: boolean, subject: string): PictureProps => ({
  palette: failed ? picturePalette.fog : picturePalette.checking,
  waiting: !failed,
  titleSize: failed ? undefined : "small",
  title: failed ? "I couldn’t load your accounts" : `Adding up ${subject}`,
  art: () => null,
  artHeight: netWorthArtHeight,
});
/** Why there is no total: nothing to count, or the first thing to fix. */
function noTotal(data: FinanceAccountList, kind: "cash" | "netWorth"): PictureProps {
  const reason = balancesFor(data)[kind].issues[0]?.reason;
  const empty = !data.accounts.length;
  return {
    palette: picturePalette.fog,
    title: empty
      ? "No accounts yet"
      : reason === "no_accounts"
        ? "No accounts are counted"
        : "Can’t add this up yet",
    detail: empty
      ? "Connect a bank, and what you own and owe shows up here."
      : `${balanceHint(balancesFor(data)[kind])}.`,
    art: null,
    artHeight: 80,
  };
}

type Kind = "cash" | "investing" | "retirement" | "other" | "debt";
const layerLabels: [Exclude<Kind, "debt">, string][] = [
  ["cash", "Cash"],
  ["investing", "Investing"],
  ["retirement", "Retirement"],
  ["other", "Other assets"],
];

/** The layer an account belongs to. */
function kindOf(account: FinanceAccount, structure: ReturnType<typeof accountStructure>): Kind {
  if (account.kind === "debt") return "debt";
  if (account.kind === "cash") return "cash";
  if (account.kind !== "investment") return "other";
  return structure.get(account.id)?.role === "retirement" ? "retirement" : "investing";
}

/** The last amount the bank gave for an account it stopped sharing, in the person's share. */
export function lastKnownBalance(
  account: FinanceAccount,
  history: FinanceBalanceHistory | undefined,
) {
  const known = ownedBalance(account);
  if (known !== null) return known;
  const point = history?.points.findLast((item) => item.accountId === account.id);
  return point ? ownedBalance({ ...account, balance: point.balanceCents / 100 }) : null;
}

/**
 * What is owned in layers, and what is owed under them. It runs over time as far back as every
 * counted account's own bank balances reach, and is level when there is only today.
 */
export function netWorthPicture(
  data: FinanceAccountList | undefined,
  failed: boolean,
  history?: FinanceBalanceHistory,
): PictureProps {
  if (!data) return waiting(failed, "what you have");
  const balances = balancesFor(data);
  const net = balanceTotal(balances.netWorth, data.accounts);
  if (net.amount === null) return noTotal(data, "netWorth");
  const { currency } = balances.netWorth;
  const missing = new Set(balances.netWorth.partial?.missingAccountIds);
  const structure = accountStructure(data.accounts);
  const included = data.accounts.filter((account) => account.includeInPlanning);
  const counted = included.flatMap((account) => {
    const amount = missing.has(account.id) ? null : ownedBalance(account);
    return amount === null ? [] : [{ account, amount, key: kindOf(account, structure) }];
  });
  const sum = (key: Kind) =>
    counted.reduce((total, item) => (item.key === key ? total + item.amount : total), 0);
  const past = netWorthHistory(
    history,
    counted.map(({ account, amount, key }) => ({
      id: account.id,
      key,
      share: account.ownershipShare,
      today: amount,
    })),
  );
  const debt = sum("debt");
  // A card paid past zero holds the person's money, so its credit is something they own.
  const credit = Math.max(0, -debt);
  const kinds: LayerInput[] = layerLabels.map(([key, label]) => ({
    key,
    label,
    amount: sum(key) + (key === "other" ? credit : 0),
    values: past?.values.get(key),
  }));
  const owned = kinds.filter((layer) => layer.amount > 0);
  // An overdrawn account is money owed, so it lies below the ground too.
  const owedExactly = kinds.reduce(
    (total, layer) => total + Math.max(0, -layer.amount),
    Math.max(0, debt),
  );
  // Each amount rounds on its own, so it reads the same here, on Cash and in the rows. The layers can
  // then differ from their total by a dollar.
  const owed = wholeAmount(owedExactly);
  const own = owned.reduce((total, layer) => total + layer.amount, 0);
  const unread = included.filter((account) => missing.has(account.id));
  const gone = droppedAccounts(unread)[0];
  const goneAmount = gone && lastKnownBalance(gone, history);
  const goneKind = gone && kindOf(gone, structure);
  // An account the bank stopped sharing keeps its place, dimmed, and says it isn't in the total.
  const left: LayerInput[] =
    gone && goneAmount && goneAmount > 0 && goneKind !== "debt" && unread.length === 1
      ? [
          {
            key: "missing",
            label:
              layerLabels.find(
                ([key]) => key === goneKind && !counted.some((item) => item.key === key),
              )?.[1] ?? gone.name,
            amount: goneAmount,
          },
        ]
      : [];
  const totals = past?.dates.map((_, index) =>
    [...past.values].reduce(
      (total, [key, line]) => total + (key === "debt" ? -1 : 1) * (line[index] ?? 0),
      0,
    ),
  );
  const cardsOnly = included.every(
    (account) => account.kind !== "debt" || structure.get(account.id)?.role === "credit_card",
  );
  const debtLabel = cardsOnly && debt > 0 ? "Cards" : "Owed";
  return {
    palette: picturePalette.ground,
    titleSize: "small",
    title: missing.size
      ? `Net worth, without ${missing.size === 1 ? "one account" : `${missing.size} accounts`}`
      : "Net worth",
    figure: wholeMoney(net.amount, currency),
    detail: missing.size
      ? undefined
      : ((past && totals && netWorthChange(past.dates, totals, currency)) ??
        `You own ${wholeMoney(own, currency)} and owe ${owed ? wholeMoney(owed, currency) : "nothing"}.`),
    art: (height) => (
      <NetWorthLayers
        layers={[...owned, ...left]}
        owed={{ amount: owed, values: past?.values.get("debt") }}
        owedLabel={debtLabel}
        at={past?.at}
        currency={currency}
        height={height}
      />
    ),
    artHeight: netWorthArtHeight,
    artLabel: [
      ...owned.map((layer) => `${layer.label} ${wholeMoney(layer.amount, currency)}`),
      ...left.map((layer) => `${layer.label}, not counted`),
      ...(owed ? [`${debtLabel} ${wholeMoney(-owed, currency)}`] : []),
    ].join(", "),
  };
}

/** How long the cash would cover the approved plan's bills and everyday money. */
export function cashMonths(cash: number, plan: FinanceBudgetVersion | null | undefined) {
  if (plan?.status !== "active") return null;
  const monthly = planBands(plan.allocations)
    .filter((band) => band.key === "bills" || band.key === "everyday")
    .reduce((sum, band) => sum + band.amount, 0);
  if (!(monthly > 0) || !(cash > 0)) return null;
  const months = Math.round(cash / monthly);
  return `${
    cash < monthly * 0.75
      ? "Less than a month"
      : months <= 1
        ? "About a month"
        : `About ${months} months`
  } of bills and everyday money`;
}

export function cashPicture(
  data: FinanceAccountList | undefined,
  failed: boolean,
  plan: FinanceBudgetVersion | null | undefined,
): PictureProps {
  if (!data) return waiting(failed, "your cash");
  const { cash } = balancesFor(data);
  const total = balanceTotal(cash, data.accounts);
  if (total.amount === null) return noTotal(data, "cash");
  return {
    palette: picturePalette.okay,
    titleSize: "small",
    title: "Cash",
    figure: wholeMoney(total.amount, cash.currency),
    detail:
      [cash.currency === "USD" ? cashMonths(total.amount, plan) : null, total.note]
        .filter(Boolean)
        .join(". ") || undefined,
    art: null,
    // Only the band the page covers, and a little sky above it.
    artHeight: 44,
  };
}
