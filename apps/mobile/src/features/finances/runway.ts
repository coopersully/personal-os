import {
  type FinanceGlance,
  type FinanceIncomeStream,
  type FinancePayday,
  type FinanceRecurringObligation,
  type FinanceRecurringOccurrencesView,
  financeGlanceDayWords,
  financeGlanceMoneyWords,
  financeSetupOccurrencesBetween,
} from "@personal-os/domain";
import { formatLocalDate } from "./presentation";

const day = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / day;
export const addDays = (date: string, days: number) =>
  new Date((dayNumber(date) + days) * day).toISOString().slice(0, 10);

export type RunwayBill = { name: string; date: string; cents: number };

/**
 * The bills still to pay from today through payday. Bills with a saved schedule come from the
 * upcoming list. The rest repeat from their next date, the way the server counts them before payday.
 */
export function runwayBills(
  {
    occurrences,
    unavailableSources,
  }: Pick<FinanceRecurringOccurrencesView, "occurrences" | "unavailableSources">,
  obligations: readonly FinanceRecurringObligation[] | undefined,
  { today, until }: { today: string; until: string },
): RunwayBill[] {
  const unscheduled = new Set(
    unavailableSources.flatMap(({ source, reason }) =>
      source.kind === "obligation" && reason === "unconfirmed_schedule" ? [source.id] : [],
    ),
  );
  return [
    ...occurrences.flatMap((item) =>
      item.source.kind === "obligation" &&
      item.inCurrentSchedule &&
      item.remainingExpectedCents &&
      item.localDate >= today &&
      item.localDate <= until
        ? [{ name: item.displayName, date: item.localDate, cents: item.remainingExpectedCents }]
        : [],
    ),
    ...(obligations ?? [])
      .filter((bill) => bill.status === "active" && unscheduled.has(bill.id))
      .flatMap((bill) =>
        financeSetupOccurrencesBetween(
          bill.nextExpectedDate,
          bill.cadence,
          today,
          addDays(until, 1),
        ).map((date) => ({
          name: bill.displayName,
          date,
          cents: Math.round(bill.expectedAmount * 100),
        })),
      ),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/**
 * Whether money may arrive before payday. The server's left-to-spend is the lowest point on the
 * way, not the end, so with a deposit in between the hill can't be built back from it. Null while
 * pay without a saved schedule is still unread.
 */
export function incomeBeforePayday(
  {
    occurrences,
    unavailableSources,
  }: Pick<FinanceRecurringOccurrencesView, "occurrences" | "unavailableSources">,
  streams: readonly FinanceIncomeStream[] | undefined,
  { today, until }: { today: string; until: string },
): boolean | null {
  if (
    occurrences.some(
      (item) =>
        item.source.kind === "income" &&
        item.inCurrentSchedule &&
        item.remainingExpectedCents !== 0 &&
        item.localDate >= today &&
        item.localDate < until,
    )
  )
    return true;
  const unscheduled = unavailableSources.filter(({ source }) => source.kind === "income");
  if (!unscheduled.length) return false;
  if (!streams) return null;
  return unscheduled.some(({ source, reason }) => {
    const next = streams.find((stream) => stream.id === source.id)?.nextExpectedDate;
    // Without a date nohmi can't rule a deposit out.
    return reason !== "unconfirmed_schedule" || !next || next < until;
  });
}

/** Whole currency units, rounded to the nearest one. The rows below the drawing keep the cents. */
export const wholeMoney = (cents: number, currency: string | null) =>
  financeGlanceMoneyWords(Math.round(cents / 100) * 100, currency, "down");

export type RunwayStop = {
  /** Days from today. */
  day: number;
  /** What is left once this day's bills are paid. */
  cents: number;
  billCents: number;
  label: string;
};
export type Runway = {
  days: number;
  /** What there is today, before those bills. */
  startCents: number;
  endCents: number;
  stops: RunwayStop[];
  payday: string;
};

const shortName = (name: string) => (name.length > 18 ? `${name.slice(0, 17).trimEnd()}…` : name);

/**
 * Money from today to payday. The server's left-to-spend is what remains after every bill, so the
 * hill ends there and is built backwards from it: before each bill there was that much more.
 */
export function buildRunway({
  leftCents,
  currency,
  today,
  until,
  bills,
}: {
  leftCents: number;
  currency: string | null;
  today: string;
  until: string;
  bills: readonly RunwayBill[];
}): Runway | null {
  const days = dayNumber(until) - dayNumber(today);
  if (!(days > 0)) return null;
  const byDay = new Map<number, RunwayBill[]>();
  for (const bill of bills) {
    const at = dayNumber(bill.date) - dayNumber(today);
    byDay.set(at, [...(byDay.get(at) ?? []), bill]);
  }
  const startCents = leftCents + bills.reduce((sum, bill) => sum + bill.cents, 0);
  let cents = startCents;
  const stops = [...byDay]
    .sort(([a], [b]) => a - b)
    .map(([at, due]) => {
      const billCents = due.reduce((sum, bill) => sum + bill.cents, 0);
      cents -= billCents;
      const name = due.length === 1 ? shortName(due[0]?.name ?? "") : `${due.length} bills`;
      return { day: at, cents, billCents, label: `${name} ${wholeMoney(billCents, currency)}` };
    });
  return {
    days,
    startCents,
    endCents: leftCents,
    stops,
    payday: `Payday ${formatLocalDate(until)}`,
  };
}

const width = 390;
const startX = 18;
const sunX = 338;
export const runwayHeight = 210;
/** The page below covers the bottom of the drawing, so the ground sits just above its edge. */
const coveredBy = 34;
const top = 44;

type Box = { left: number; right: number; top: number; bottom: number };
const touches = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** Generous for the system font, so a label that fits here fits on the phone. */
const textWidth = (text: string, size: number) => text.length * size * 0.54;

export type RunwayLabel = { text: string; x: number; y: number; end: boolean };
export type RunwayShape = {
  /**
   * What must stay, drawn only when the hill goes below it. It is zero or the person's protected
   * minimum; the app isn't told which, so the drawing never claims the money has run out.
   */
  keep: (RunwayLabel & { line: number }) | null;
  line: string;
  area: string;
  start: { x: number; y: number };
  sun: { x: number; y: number };
  dots: { x: number; y: number }[];
  labels: (RunwayLabel & { dot: { x: number; y: number } })[];
  payday: RunwayLabel;
};

/** Places the hill, its bills and up to three labels on the 390-wide canvas. */
export function runwayShape(runway: Runway): RunwayShape {
  const { startCents, endCents, stops, days } = runway;
  const high = Math.max(0, startCents);
  const low = Math.max(0, -Math.min(startCents, endCents));
  const floor = runwayHeight - coveredBy;
  // Even below what must stay, the hill keeps some height: there may still be money.
  const deepest = floor - 32;
  const ground = low
    ? Math.min(deepest - 14, Math.max(104, top + ((deepest - top) * high) / (high + low)))
    : floor;
  const scale = Math.min(
    high ? (ground - top) / high : Number.POSITIVE_INFINITY,
    low ? (deepest - ground) / low : Number.POSITIVE_INFINITY,
  );
  const y = (cents: number) => (cents ? ground - cents * scale : ground);

  // Bills keep their day's place, nudged only so neighbors, today and the sun stay apart.
  // When the hill goes below what must stay, that line's label needs the space on the right.
  const lastX = low ? 262 : sunX - 34;
  const step = Math.min(14, (lastX - 44) / Math.max(1, stops.length));
  const dots: { x: number; y: number }[] = [];
  for (const [index, stop] of stops.entries()) {
    const latest = lastX - (stops.length - 1 - index) * step;
    const real = startX + (stop.day * (sunX - startX)) / days;
    dots.push({
      x: Math.min(latest, Math.max(real, (dots.at(-1)?.x ?? 30) + step)),
      y: y(stop.cents),
    });
  }

  const start = { x: startX, y: y(startCents) };
  const n = (value: number) => Number(value.toFixed(1));
  let line = `M0 ${n(start.y)} L${startX} ${n(start.y)}`;
  let from = start;
  const slopes: { from: { x: number; y: number }; to: { x: number; y: number } }[] = [];
  for (const dot of dots) {
    const begin = { x: Math.max(from.x, dot.x - 96), y: from.y };
    const middle = (begin.x + dot.x) / 2;
    line += ` L${n(begin.x)} ${n(begin.y)} C${n(middle)} ${n(begin.y)} ${n(middle)} ${n(dot.y)} ${n(dot.x)} ${n(dot.y)}`;
    slopes.push({ from, to: dot });
    from = dot;
  }
  const end = { x: sunX, y: from.y };
  slopes.push({ from, to: { x: width, y: from.y } });
  line += ` L${sunX} ${n(end.y)}`;
  const area = `${line} L${width} ${n(end.y)} L${width} ${runwayHeight} L0 ${runwayHeight} Z`;

  // A label may never cross the hill: it is falling, so the highest point under a label is the
  // height at its left edge.
  const surface = (x: number) => {
    const part = slopes.find((slope) => x < slope.to.x) ?? slopes.at(-1);
    return part ? part.from.y : end.y;
  };
  const sun = { x: sunX, y: floor };
  type Spot = { x: number; y: number; end: boolean };
  const boxOf = (text: string, size: number, { x, y, end }: Spot): Box => {
    const left = end ? x - textWidth(text, size) : x;
    return { left: left - 4, right: left + textWidth(text, size) + 4, top: y - 12, bottom: y + 4 };
  };
  const above = (box: Box) => box.bottom <= surface(box.left + 4) - 3;
  const paydaySpot = { x: 372, y: low ? ground - 26 : Math.min(floor - 66, end.y - 16), end: true };
  const keep = low
    ? { text: "What must stay", x: 372, y: ground - 7, end: true, line: ground }
    : null;
  const payday = { text: runway.payday, ...paydaySpot };
  const blocked: Box[] = [
    { ...boxOf(payday.text, 13, paydaySpot), top: paydaySpot.y - 15 },
    { left: sunX - 24, right: sunX + 24, top: floor - 24, bottom: floor + 24 },
    ...(keep
      ? [
          boxOf(keep.text, 12.5, keep),
          { left: 0, right: width, top: keep.line - 2, bottom: keep.line + 2 },
        ]
      : []),
  ];
  type Placed = RunwayLabel & { dot: { x: number; y: number }; box: Box; stem: Box };
  // The three largest bills are named, each with the places its label could go, nearest first.
  const wanted = stops
    .map((stop, index) => ({ stop, dot: dots[index] as { x: number; y: number } }))
    .sort((a, b) => b.stop.billCents - a.stop.billCents)
    .slice(0, 3)
    .sort((a, b) => a.dot.x - b.dot.x)
    .map(({ stop, dot }) =>
      [14, 23, 32, 41, 50, 59, 68].flatMap((up) =>
        [3, -40].flatMap((across): Placed[] => {
          const spot = { x: dot.x + across, y: dot.y - up, end: false };
          const box = boxOf(stop.label, 12.5, spot);
          // A raised label is joined to its dot by a thin line.
          const stem = { left: dot.x - 2, right: dot.x + 2, top: box.bottom, bottom: dot.y - 8 };
          return box.left >= 0 &&
            box.right <= width &&
            box.top >= 0 &&
            above(box) &&
            !blocked.some((other) => touches(box, other)) &&
            !touches(stem, blocked[0] as Box)
            ? [{ text: stop.label, ...spot, dot, box, stem }]
            : [];
        }),
      ),
    );
  const clear = (a: Placed, b: Placed) =>
    !touches(a.box, b.box) && !touches(a.stem, b.box) && !touches(a.box, b.stem);
  const lift = (set: Placed[]) => set.reduce((sum, label) => sum + label.dot.y - label.y, 0);
  /** As many labels as fit without touching, sitting as close to their dots as they can. */
  const arrange = (index: number, set: Placed[]): Placed[] => {
    const spots = wanted[index];
    if (!spots) return set;
    let best = arrange(index + 1, set);
    for (const spot of spots) {
      if (!set.every((other) => clear(spot, other))) continue;
      const next = arrange(index + 1, [...set, spot]);
      if (next.length > best.length || (next.length === best.length && lift(next) < lift(best)))
        best = next;
    }
    return best;
  };
  const labels = arrange(0, []).map(({ text, x, y, end, dot }) => ({ text, x, y, end, dot }));
  return { keep, line, area, start, sun, dots, labels, payday };
}

/** The drawing in words, for people who can't see it. */
export function runwayWords(
  runway: Pick<Runway, "endCents">,
  bills: readonly RunwayBill[],
  { today, until, currency }: { today: string; until: string; currency: string | null },
) {
  const due = bills
    .slice(0, 6)
    .map(
      (bill) =>
        `${bill.name} ${wholeMoney(bill.cents, currency)} ${financeGlanceDayWords(bill.date, today)}`,
    );
  const more = bills.length - due.length;
  return [
    `Your money from today to payday, ${formatLocalDate(until)}.`,
    due.length
      ? `Bills on the way: ${due.join(", ")}${more ? `, and ${more} more` : ""}.`
      : "No bills on the way.",
    runway.endCents < 0
      ? "It goes below what must stay in your accounts before payday."
      : `You have ${financeGlanceMoneyWords(runway.endCents, currency, "down")} left to spend.`,
  ].join(" ");
}

type Verdict = Pick<
  FinanceGlance,
  "state" | "headline" | "reason" | "leftToSpend" | "currencyCode"
>;
export type OverviewWords = {
  tone: "okay" | "tight" | "fog";
  /** The page's summary in a few words. */
  title: string;
  detail: string;
};

const sentence = (text: string | null) => (text ? `${text}.` : "");

/** "the 31st" this month, and "January 14" after it. */
export function dayInTitle(date: string, today: string) {
  if (date.slice(0, 7) !== today.slice(0, 7))
    return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
  const day = Number(date.slice(8));
  const ending =
    day % 100 > 10 && day % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
  return `the ${day}${ending}`;
}

/**
 * What Overview says first. The verdict is the server's; the only arithmetic is the same
 * left-to-spend shared over the days until payday.
 */
export function overviewWords(
  glance: Verdict,
  {
    today,
    cash,
    payday,
    placed,
  }: {
    today: string;
    /** Such as "$1,200 in cash now"; null when there is no total. */
    cash: string | null;
    payday: Pick<FinancePayday, "nextPayday" | "billsBeforePaydayCents"> | undefined;
    /** The bills the drawing shows; null while they are still being read. */
    placed: readonly RunwayBill[] | null;
  },
): OverviewWords {
  const left = glance.leftToSpend;
  if (!left || glance.state === "cant_tell" || glance.state === "not_set_up")
    return {
      tone: "fog",
      title: glance.headline,
      detail: [sentence(glance.reason), cash ? `You have ${cash}.` : ""].filter(Boolean).join(" "),
    };
  const total = payday?.nextPayday === left.untilDate ? (payday.billsBeforePaydayCents ?? 0) : 0;
  const unplaced = placed ? total - placed.reduce((sum, bill) => sum + bill.cents, 0) : 0;
  // A bill past its date, for example: the amount counts it, but the hill has no day for it.
  const rest =
    unplaced >= 100
      ? `That already leaves out ${wholeMoney(unplaced, glance.currencyCode)} in bills not drawn here.`
      : "";
  const words = (...parts: string[]) => parts.filter(Boolean).join(" ");
  if (glance.state === "heads_up") {
    // The minimum someone keeps is a different line than running out, so the server's words say it.
    const kept = !!glance.reason?.includes("minimum");
    return {
      tone: "tight",
      title:
        left.untilDate > today
          ? `It’s tight until ${dayInTitle(left.untilDate, today)}`
          : "It’s tight until your paycheck arrives",
      detail: words(
        financeGlanceMoneyWords(left.amountCents, glance.currencyCode, "up"),
        kept ? "below the minimum you keep, before payday." : "short before payday, after bills.",
        glance.reason?.includes("below zero") ? sentence(glance.reason) : "",
        rest,
      ),
    };
  }
  const days = dayNumber(left.untilDate) - dayNumber(today);
  const each = days > 1 ? Math.floor(left.amountCents / days / 100) * 100 : 0;
  return {
    tone: "okay",
    title: `${financeGlanceMoneyWords(left.amountCents, glance.currencyCode, "down")} until ${
      left.untilDate > today ? "payday" : "your paycheck arrives"
    }`,
    detail: words(
      `${glance.headline}.`,
      // The drawing writes the day; without one the words have to.
      left.untilDate > today && !placed
        ? `Payday is ${financeGlanceDayWords(left.untilDate, today)}.`
        : "",
      each > 0 ? `That’s ${wholeMoney(each, glance.currencyCode)} a day.` : "",
      rest,
    ),
  };
}
