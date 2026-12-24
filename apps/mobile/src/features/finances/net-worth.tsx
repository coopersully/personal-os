import {
  type FinanceAccountList,
  type FinanceBudgetVersion,
  financeOwnedBalanceCents,
} from "@personal-os/domain";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { accountStructure } from "./account-kind";
import { NetWorthLayers, netWorthArtHeight } from "./accounts-picture";
import { balanceHint, balancesFor, balanceTotal } from "./balances";
import { type LayerInput, planBands, wholeAmount, wholeMoney, wholeParts } from "./money-pictures";

/** The person's share of one balance, in dollars. */
export function ownedBalance(account: FinanceAccountList["accounts"][number]) {
  const cents = financeOwnedBalanceCents(
    account.balance == null ? null : Math.round(account.balance * 100),
    account.ownershipShare == null ? null : Math.round(account.ownershipShare * 10000),
  );
  return cents === null ? null : cents / 100;
}

const waiting = (failed: boolean, subject: string): PictureProps => ({
  palette: picturePalette.fog,
  title: failed ? "I couldn’t load your accounts" : `Adding up ${subject}`,
  art: null,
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

/** What is owned in layers, and what is owed, from today's balances. There is no history to draw. */
export function netWorthPicture(
  data: FinanceAccountList | undefined,
  failed: boolean,
): PictureProps {
  if (!data) return waiting(failed, "what you have");
  const balances = balancesFor(data);
  const net = balanceTotal(balances.netWorth, data.accounts);
  if (net.amount === null) return noTotal(data, "netWorth");
  const amount = (kind: "cash" | "investments" | "debt" | "otherAssets") =>
    balanceTotal(balances[kind], data.accounts).amount;
  const missing = new Set(balances.netWorth.partial?.missingAccountIds);
  const structure = accountStructure(data.accounts);
  const retirement = data.accounts
    .filter(
      (account) =>
        account.kind === "investment" &&
        account.includeInPlanning &&
        !missing.has(account.id) &&
        structure.get(account.id)?.role === "retirement",
    )
    .reduce((sum, account) => sum + (ownedBalance(account) ?? 0), 0);
  const investments = amount("investments") ?? 0;
  const split = retirement > 0 && retirement <= investments;
  const debt = amount("debt");
  // A card paid past zero holds the person's money, so its credit is something they own.
  const credit = Math.max(0, -(debt ?? 0));
  const kinds: LayerInput[] = [
    { key: "cash", label: "Cash", amount: amount("cash") ?? 0 },
    {
      key: "investing",
      label: "Investing",
      amount: split ? investments - retirement : investments,
    },
    { key: "retirement", label: "Retirement", amount: split ? retirement : 0 },
    { key: "other", label: "Other assets", amount: (amount("otherAssets") ?? 0) + credit },
  ];
  const owned = kinds.filter((layer) => layer.amount > 0);
  // An overdrawn account is money owed, so it lies below the ground too.
  const owedExactly = kinds.reduce(
    (sum, layer) => sum + Math.max(0, -layer.amount),
    Math.max(0, debt ?? 0),
  );
  const { currency } = balances.netWorth;
  // Rounded once, here: the layers add up to what is owned, and that less what is owed is the total.
  const owed = wholeAmount(owedExactly);
  const ownedExactly = owned.reduce((sum, layer) => sum + layer.amount, 0);
  const adding = wholeAmount(net.amount) + owed;
  const own = Math.abs(adding - ownedExactly) < 1.01 ? adding : wholeAmount(ownedExactly);
  const parts = wholeParts(
    owned.map((layer) => layer.amount),
    own,
  );
  const layers = owned.map((layer, index) => ({ ...layer, amount: parts[index] }));
  return {
    palette: picturePalette.ground,
    title: missing.size
      ? `Net worth, without ${missing.size === 1 ? "one account" : `${missing.size} accounts`}`
      : "Net worth",
    figure: wholeMoney(net.amount, currency),
    detail: [
      debt === null
        ? `You own ${wholeMoney(own, currency)}.`
        : `You own ${wholeMoney(own, currency)} and owe ${owed ? wholeMoney(owed, currency) : "nothing"}.`,
      missing.size ? `${net.note}.` : null,
    ]
      .filter(Boolean)
      .join(" "),
    art: <NetWorthLayers layers={layers} owed={owed} currency={currency} />,
    artHeight: netWorthArtHeight,
    artLabel: layers
      .map((layer) => `${layer.label} ${wholeMoney(layer.amount, currency)}`)
      .join(", "),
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
  } of bills and everyday money.`;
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
    title: "Cash",
    figure: wholeMoney(total.amount, cash.currency),
    detail:
      [
        cash.currency === "USD" ? cashMonths(total.amount, plan) : null,
        total.note && `${total.note}.`,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    art: null,
    // Only the band the page covers, and a little sky above it.
    artHeight: 44,
  };
}
