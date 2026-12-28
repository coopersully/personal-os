import { type FinanceBalanceHistory, financeOwnedBalanceCents } from "@personal-os/domain";
import { monthName, wholeAmount, wholeMoney } from "./money-pictures";
import { formatLocalDate } from "./presentation";

/** One account's part of the drawing: its layer, or "owed" for a debt. */
export type HistoryAccount<K extends string> = {
  id: string;
  key: K;
  /** The person's share, from 0 to 1. */
  share: number | null;
  /** Today's owned amount, in dollars. Null for an account whose balance is gone. */
  today: number | null;
};
export type NetWorthHistory<K extends string> = {
  /** Where each day falls, 0 at the first day and 1 today. */
  at: number[];
  dates: string[];
  /** Dollars per layer on each of those days. */
  values: Map<K, number[]>;
};

/** Enough days for a smooth edge without drawing every one of a year. */
const most = 60;

/**
 * What each layer held over time, from balances the bank really reported. It starts on the first
 * day every counted account had one, so a new account never looks like new money. Null when an
 * account has no history, such as one kept by hand, or when there is only today.
 */
export function netWorthHistory<K extends string>(
  history: FinanceBalanceHistory | undefined,
  accounts: readonly HistoryAccount<K>[],
): NetWorthHistory<K> | null {
  if (!history || !accounts.length) return null;
  const points = new Map<string, { date: string; amount: number }[]>();
  for (const account of accounts) {
    const known = history.points.flatMap((point) => {
      if (point.accountId !== account.id) return [];
      const cents = financeOwnedBalanceCents(
        point.balanceCents,
        account.share === null ? null : Math.round(account.share * 10_000),
      );
      return cents === null ? [] : [{ date: point.date, amount: cents / 100 }];
    });
    if (!known.length) return null;
    points.set(account.id, known);
  }
  const start = [...points.values()].reduce(
    (latest, [first]) => (first && first.date > latest ? first.date : latest),
    "",
  );
  if (start >= history.asOf) return null;
  const changed = [
    ...new Set([start, ...[...points.values()].flat().map((point) => point.date), history.asOf]),
  ]
    .filter((date) => date >= start && date <= history.asOf)
    .sort();
  const step = Math.max(1, Math.ceil(changed.length / most));
  const dates = changed.filter((_, index) => index % step === 0 || index === changed.length - 1);
  const values = new Map<K, number[]>();
  for (const account of accounts) {
    const known = points.get(account.id) ?? [];
    const line = values.get(account.key) ?? dates.map(() => 0);
    values.set(
      account.key,
      dates.map((date, index) => {
        const reported = known.findLast((point) => point.date <= date)?.amount ?? 0;
        // The end is today's own balance, so the drawing meets the amounts written on it.
        const amount = index === dates.length - 1 ? (account.today ?? reported) : reported;
        return (line[index] ?? 0) + amount;
      }),
    );
  }
  const first = Date.parse(start);
  const span = Date.parse(history.asOf) - first;
  return { at: dates.map((date) => (Date.parse(date) - first) / span), dates, values };
}

const change = (amount: number, currency: string | null) =>
  `${amount < 0 ? "Down" : "Up"} ${wholeMoney(Math.abs(amount), currency)}`;

/**
 * How the total moved this month and this year. A period counts only when the history reaches
 * back to its start; until then the words name the day it does start on.
 */
export function netWorthChange(
  dates: readonly string[],
  totals: readonly number[],
  currency: string | null,
): string | null {
  const today = dates.at(-1);
  const now = totals.at(-1);
  if (!today || now === undefined || dates.length < 2) return null;
  /** The total as a period opened: on its first day, or on the last known day before it. */
  const since = (start: string) => {
    const index = dates.findLastIndex((date) => date <= start);
    return index < 0 || index === dates.length - 1 ? null : now - (totals[index] ?? 0);
  };
  const month = since(`${today.slice(0, 7)}-01`);
  const year = since(`${today.slice(0, 4)}-01-01`);
  if (month === null) {
    const moved = now - (totals[0] ?? 0);
    const day = formatLocalDate(dates[0] as string);
    return wholeAmount(moved) ? `${change(moved, currency)} since ${day}` : `The same as on ${day}`;
  }
  const monthly = wholeAmount(month)
    ? `${change(month, currency)} this month`
    : `The same as at the start of ${monthName(today)}`;
  if (year === null || today.slice(5, 7) === "01" || !wholeAmount(year)) return monthly;
  const yearly = change(year, currency);
  const same = wholeAmount(month) && Math.sign(month) === Math.sign(year);
  // "Up $1,240 this month and $14,010 this year" says the direction once.
  return `${monthly} and ${same ? yearly.replace(/^\w+ /, "") : yearly.toLowerCase()} this year`;
}
