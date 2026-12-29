import { addMonths, formatDateOnly } from "../time.js";
import { type FinanceMonth, type FinanceMonths, financeMonthFinishedDay } from "./months.js";

/** Whole dollars, because the pages a sentence opens hold the cents. */
export function financeMonthMoney(value: number, signed = false) {
  const dollars = Math.round(Math.abs(value) / 100);
  const sign = !dollars ? "" : value < 0 ? "−" : signed ? "+" : "";
  return `${sign}$${dollars.toLocaleString("en-US")}`;
}

/** A usual amount is an estimate, so it reads to the nearest ten dollars. */
export const financeAboutMoney = (value: number) =>
  financeMonthMoney(Math.round(value / 1000) * 1000);

export const financeMonthName = (month: string) => formatDateOnly(`${month}-01`, { month: "long" });

/** The averaged months: "June to November", or each one when a month between is left out. */
export function financeMonthsSpan(months: readonly string[]) {
  const [first = ""] = months;
  const last = months.at(-1) ?? first;
  if (!first) return "";
  if (first === last) return financeMonthName(first);
  return months.every((month, index) => month === addMonths(first, index))
    ? `${financeMonthName(first)} to ${financeMonthName(last)}`
    : `${months.slice(0, -1).map(financeMonthName).join(", ")} and ${financeMonthName(last)}`;
}

/** Close enough to usual that the difference says nothing. */
export const isUsualMonthAmount = (value: number, usual: number) =>
  Math.abs(value - usual) < Math.max(2500, Math.abs(usual) * 0.05);

/** A category has to be this much over usual before it is worth pointing out. */
const aboveUsualCents = 15_000;
/** Well above usual, for a category: a quarter more and at least $150. */
export const isWellAboveUsualMonth = (value: number, usual: number) =>
  value - usual >= Math.max(aboveUsualCents, usual * 0.25);

export type FinanceMonthsWords = { title: string; detail: string; tone: "okay" | "tight" | "fog" };

/** The usual month in one sentence and one line. */
export function financeUsualMonthWords(view: FinanceMonths): FinanceMonthsWords {
  const { average, months, history } = view;
  const thisMonth = financeMonthName(view.asOf.slice(0, 7));
  if (!average) {
    if (history.loading)
      return {
        title: "Getting your past months",
        detail: `${thisMonth} is here. The rest are on their way.`,
        tone: "okay",
      };
    return history.from
      ? {
          title: "Your usual month isn’t ready",
          detail: "It shows up here once a whole month has finished.",
          tone: "okay",
        }
      : {
          title: "No months yet",
          detail: "Connect a bank and your past months show up here.",
          tone: "fog",
        };
  }
  const gap = months.find((item) => item.state === "gap" || item.state === "unreadable");
  const span = financeMonthsSpan(average.months);
  const detail = gap
    ? `Without ${financeMonthName(gap.month)}, which ${gap.state === "gap" ? "has a gap" : "doesn’t add up yet"}.`
    : average.months.length === 1
      ? `Going by ${span}, your one finished month.`
      : `Average of ${span}.`;
  return average.keptCents < 0
    ? {
        title: `You spend about ${financeAboutMoney(-average.keptCents)} a month more than comes in`,
        detail,
        tone: "tight",
      }
    : {
        title: `You keep about ${financeAboutMoney(average.keptCents)} a month`,
        detail,
        tone: "okay",
      };
}

const dayWords = (date: string) => formatDateOnly(date, { month: "long", day: "numeric" });
const dayRange = (from: string, through: string) =>
  from === through
    ? dayWords(from)
    : `${dayWords(from)} to ${from.slice(0, 7) === through.slice(0, 7) ? Number(through.slice(8)) : dayWords(through)}`;

/** Why a month that is over stays out of the average. */
function leftOut(view: FinanceMonths, item: FinanceMonth) {
  if (item.state === "settling") return "Late charges may still land.";
  if (item.state === "partial")
    return `Your history starts ${dayWords(view.history.from ?? item.from)}, so it stays out of your average.`;
  if (item.state === "gap" && item.gap)
    return `${item.gap.accountName} is missing ${dayRange(item.gap.from, item.gap.through)}, so it stays out of your average.`;
  return null;
}

function currentMonthWords(item: FinanceMonth, kept: number): FinanceMonthsWords {
  const month = financeMonthName(item.month);
  const unfinished = `${month} isn’t finished.`;
  const expected = item.expected?.keptCents;
  if (expected == null)
    return {
      title:
        kept < 0
          ? `${financeMonthMoney(-kept)} more out than in so far`
          : `You’ve kept ${financeMonthMoney(kept)} so far`,
      detail: unfinished,
      tone: "okay",
    };
  const detail = `${unfinished} ${financeMonthMoney(Math.abs(kept))} ${kept < 0 ? "over" : "kept"} so far.`;
  return expected < 0
    ? {
        title: `On track to spend ${financeAboutMoney(-expected)} more than comes in`,
        detail,
        tone: "tight",
      }
    : { title: `On track to keep ${financeAboutMoney(expected)}`, detail, tone: "okay" };
}

/** One month in one sentence and one line. */
export function financeMonthWords(view: FinanceMonths, item: FinanceMonth): FinanceMonthsWords {
  const month = financeMonthName(item.month);
  if (!item.totals)
    return {
      title: `${month} doesn’t add up yet`,
      detail: "Some of its transactions need a look first. It stays out of your average.",
      tone: "fog",
    };
  const kept = item.totals.keptCents;
  if (item.state === "current") return currentMonthWords(item, kept);
  const because = leftOut(view, item);
  // Part of the month is missing, so its totals can't be the headline.
  if (item.state === "gap")
    return {
      title: `${month} has a gap`,
      detail: because ?? "A bank left some days out.",
      tone: "fog",
    };
  if (kept < 0) {
    const oneOff = item.notes.find((note) => note.kind === "one_off");
    return {
      title: `You spent ${financeMonthMoney(-kept)} more than came in`,
      detail: because
        ? `${month}. ${because}`
        : oneOff
          ? `${month} had one large purchase: ${oneOff.title}.`
          : `${month}.`,
      tone: "tight",
    };
  }
  const usual =
    view.average && view.average.months.length > 1 ? kept - view.average.keptCents : null;
  return {
    title: `You kept ${financeMonthMoney(kept)} in ${month}`,
    detail:
      because ??
      (usual === null
        ? "What came in, less what went out."
        : Math.abs(usual) < 100
          ? "The same as your average."
          : `${financeMonthMoney(Math.abs(usual))} ${usual > 0 ? "more" : "less"} than your average.`),
    tone: "okay",
  };
}

/** Days a finished month stays news. */
const newsDays = 7;

/** Last month in one sentence and one line, for the first days after it finishes. */
export function financeMonthFinished(
  view: FinanceMonths,
): { month: string; title: string; line: string } | null {
  const day = Number(view.asOf.slice(8));
  if (day < financeMonthFinishedDay || day >= financeMonthFinishedDay + newsDays) return null;
  const last = addMonths(view.asOf.slice(0, 7), -1);
  const item = view.months.find((candidate) => candidate.month === last);
  if (item?.state !== "finished" || !item.totals) return null;
  const name = financeMonthName(item.month);
  const { keptCents: kept, inCents, outCents } = item.totals;
  const usual = view.average && view.average.months.length > 1 ? kept - view.average.keptCents : 0;
  const compared =
    Math.abs(usual) < 100
      ? ""
      : `, ${financeMonthMoney(Math.abs(usual))} ${usual > 0 ? "over" : "under"} your average`;
  const change = item.netWorth?.changeCents;
  const worth =
    change === undefined
      ? null
      : `Net worth is ${change < 0 ? "down" : "up"} ${financeMonthMoney(Math.abs(change))}.`;
  const [note] = item.notes;
  return {
    month: item.month,
    title:
      kept < 0
        ? `You spent ${financeMonthMoney(-kept)} more than came in during ${name}.`
        : `You kept ${financeMonthMoney(kept)} in ${name}${compared}.`,
    line:
      [worth, note && `${note.title}.`].filter(Boolean).join(" ") ||
      `${financeMonthMoney(inCents)} came in and ${financeMonthMoney(outCents)} went out.`,
  };
}
