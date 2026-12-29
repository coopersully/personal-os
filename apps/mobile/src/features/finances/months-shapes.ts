import {
  type FinanceMonth,
  type FinanceMonths,
  financeAboutMoney,
  financeMonthMoney,
  financeMonthName,
  formatDateOnly,
  isUsualMonthAmount,
} from "@personal-os/domain";

/** One column of a monthly drawing, on whatever canvas it was asked for. */
export type MonthColumn = { month: string; x: number; width: number; label: string };
/** Room under the bars for the months, above the band the page covers. */
const belowBars = 60;
const aboveBars = 26;

export const shortMonth = (month: string) => formatDateOnly(`${month}-01`, { month: "short" });

/** Each month's place across the drawing. */
export function monthColumns(
  months: readonly { month: string }[],
  { width = 390, inset = 18, gap = 10 } = {},
): MonthColumn[] {
  const size = Math.min(64, (width - 2 * inset - gap * (months.length - 1)) / months.length);
  const used = size * months.length + gap * (months.length - 1);
  // A few months sit together in the middle instead of stretching into slabs.
  const start = (width - used) / 2;
  return months.map(({ month }, index) => ({
    month,
    x: start + index * (size + gap),
    width: size,
    label: shortMonth(month),
  }));
}

/** Nothing to draw for a month whose entries are missing or don't add up. */
export const isMonthUnknown = (item: Pick<FinanceMonth, "state" | "totals">) =>
  !item.totals || item.state === "gap" || item.state === "unreadable";

export type MonthBar = MonthColumn & {
  /** The tops, from the drawing's own top. `base` is where every bar stands. */
  base: number;
  inTop: number;
  outTop: number;
  /** Where this month is expected to end up. */
  expectedTop: number | null;
  over: boolean;
  unknown: boolean;
};

/** In is the bar's height, Out the green part of it, and the rest is what was kept. */
export function monthBars(
  months: readonly FinanceMonth[],
  height: number,
  canvas?: Parameters<typeof monthColumns>[1],
  above = aboveBars,
): MonthBar[] {
  const base = height - belowBars;
  const shown = (cents: number | null | undefined) => Math.max(0, cents ?? 0);
  const most = Math.max(
    1,
    ...months.flatMap((item) =>
      isMonthUnknown(item)
        ? []
        : [
            shown(item.totals?.inCents),
            shown(item.totals?.outCents),
            shown(item.expected?.inCents),
            shown(item.expected?.outCents),
          ],
    ),
  );
  const top = (cents: number) => base - (cents / most) * (base - above);
  return monthColumns(months, canvas).map((column, index) => {
    const item = months[index] as FinanceMonth;
    const came = shown(item.totals?.inCents);
    const went = shown(item.totals?.outCents);
    const expected = Math.max(shown(item.expected?.inCents), shown(item.expected?.outCents));
    return {
      ...column,
      base,
      inTop: top(came),
      outTop: top(went),
      expectedTop: expected > Math.max(came, went) ? top(expected) : null,
      over: went > came,
      unknown: isMonthUnknown(item),
    };
  });
}

/** One value a month, as tall as it is large. */
export function valueBars(
  months: readonly { month: string }[],
  values: readonly (number | null)[],
  height: number,
) {
  const base = height - belowBars;
  const most = Math.max(1, ...values.map((value) => value ?? 0));
  return monthColumns(months).map((column, index) => {
    const value = values[index] ?? null;
    return {
      ...column,
      base,
      value,
      top: base - (Math.max(0, value ?? 0) / most) * (base - aboveBars),
    };
  });
}

/** Every paycheck as its own block, stacked in the month it arrived. */
export function paycheckBlocks(months: readonly FinanceMonth[], height: number) {
  const base = height - belowBars;
  const stacks = months.map((item) => [
    ...item.paychecks.map((pay) => ({ cents: pay.cents, expected: false })),
    ...(item.expected?.paychecks ?? []).map((pay) => ({ cents: pay.cents, expected: true })),
  ]);
  const gap = 3;
  const total = (stack: { cents: number }[]) => stack.reduce((sum, pay) => sum + pay.cents, 0);
  const most = Math.max(1, ...stacks.map(total));
  const room = base - 16 - gap * Math.max(0, ...stacks.map((stack) => stack.length - 1));
  return monthColumns(months).map((column, index) => {
    let y = base;
    return {
      ...column,
      base,
      unknown: isMonthUnknown(months[index] as FinanceMonth),
      blocks: (stacks[index] ?? []).map((pay) => {
        const size = Math.max(4, (pay.cents / most) * room);
        const block = { y: y - size, height: size, expected: pay.expected };
        y -= size + gap;
        return block;
      }),
    };
  });
}

/**
 * Net worth as a staircase: the ground each month started on, what was kept, and what moved by
 * itself. A part that fell is missing from the step instead of drawn upside down.
 */
export function worthSteps(months: readonly FinanceMonth[], height: number) {
  const known = months.filter((item) => item.netWorth && item.totals);
  if (!known.length) return [];
  const parts = known.map((item) => {
    const worth = item.netWorth as NonNullable<FinanceMonth["netWorth"]>;
    return {
      month: item.month,
      start: worth.endCents - worth.changeCents,
      end: worth.endCents,
      change: worth.changeCents,
      kept: Math.max(0, item.totals?.keptCents ?? 0),
      markets: Math.max(0, worth.marketsCents),
    };
  });
  const highest = Math.max(...parts.map((part) => part.start + part.kept + part.markets));
  const lowest = Math.min(...parts.flatMap((part) => [part.start, part.end]));
  // The steps are the point, so the drawing starts a little under the lowest one.
  const floor = lowest - Math.max(1, (highest - lowest) * 0.35);
  const ground = height - belowBars;
  const y = (cents: number) => ground - ((cents - floor) / (highest - floor)) * (ground - 34);
  const width = 390 / parts.length;
  return parts.map((part, index) => ({
    month: part.month,
    label: shortMonth(part.month),
    change: part.change,
    x: index * width,
    width,
    start: y(part.start),
    kept: y(part.start) - y(part.start + part.kept),
    markets: y(part.start) - y(part.start + part.markets),
  }));
}

export type Tile = { x: number; y: number; width: number; height: number };
/** Fills a box with one tile per value, each as large as its share and as square as it can be. */
export function treemap(values: readonly number[], box: Tile): Tile[] {
  const tiles: Tile[] = [];
  let { x, y, width, height } = box;
  let from = 0;
  while (from < values.length) {
    const rest = values.slice(from);
    const total = rest.reduce((sum, value) => sum + value, 0);
    const short = Math.min(width, height);
    let take = 1;
    let best = Number.POSITIVE_INFINITY;
    let depth = 0;
    for (let count = 1; count <= rest.length; count++) {
      const row = rest.slice(0, count);
      const sum = row.reduce((all, value) => all + value, 0);
      const deep = ((sum / total) * width * height) / short;
      const worst = Math.max(
        ...row.map((value) => {
          const long = (value / sum) * short;
          return Math.max(deep / long, long / deep);
        }),
      );
      if (worst >= best) break;
      best = worst;
      take = count;
      depth = deep;
    }
    const row = rest.slice(0, take);
    const sum = row.reduce((all, value) => all + value, 0);
    let along = 0;
    for (const value of row) {
      const long = (value / sum) * short;
      tiles.push(
        width >= height
          ? { x, y: y + along, width: depth, height: long }
          : { x: x + along, y, width: long, height: depth },
      );
      along += long;
    }
    if (width >= height) {
      x += depth;
      width -= depth;
    } else {
      y += depth;
      height -= depth;
    }
    from += take;
  }
  return tiles;
}

/** "Same as usual", or how far from it, under a heading that says it is against usual. */
export function againstUsual(cents: number, usual: number) {
  if (isUsualMonthAmount(cents, usual)) return "Same as usual";
  const change = cents - usual;
  return `${financeMonthMoney(Math.abs(change))} ${change > 0 ? "more" : "less"}`;
}

type Shop = { name: string; detail: string; cents: number };
export type CategoryStory = {
  name: string;
  title: string;
  detail: string;
  /** One value per month of the view, null where the month can't be read. */
  values: (number | null)[];
  average: number;
  /** The shops behind the change, or the ones it mostly goes to when nothing changed. */
  shops: { title: string; change: boolean; rows: Shop[] } | null;
};

const visits = (count: number) => `${count} ${count === 1 ? "visit" : "visits"}`;

/** What six months of one category say, and which shops explain it. */
export function categoryStory(view: FinanceMonths, id: string): CategoryStory | null {
  const { average, months } = view;
  const row =
    average?.categories.find((item) => item.id === id) ??
    months.flatMap((item) => item.categories).find((item) => item.id === id);
  if (!row) return null;
  const of = (item: FinanceMonth) => item.categories.find((category) => category.id === id);
  const values = months.map((item) => (isMonthUnknown(item) ? null : (of(item)?.cents ?? 0)));
  const averaged = months.filter((item) => average?.months.includes(item.month));
  const cents = averaged.map((item) => of(item)?.cents ?? 0);
  const first = averaged[0];
  const last = averaged.at(-1);
  const usual = average?.categories.find((item) => item.id === id)?.cents ?? 0;
  const spent = cents.at(-1) ?? 0;
  if (!average || !first || !last)
    return {
      name: row.name,
      title: `${financeMonthMoney(values.at(-1) ?? 0)} on ${row.name} so far`,
      detail: "Your usual month shows up once a whole month has finished.",
      values,
      average: usual,
      shops: null,
    };
  const climbs =
    cents.length > 2 && cents.every((value, at) => !at || value > (cents[at - 1] ?? 0));
  const falls = cents.length > 2 && cents.every((value, at) => !at || value < (cents[at - 1] ?? 0));
  const before = cents[0] ?? 0;
  const moved = averaged.length > 1 && !isUsualMonthAmount(spent, before);
  const shopOf = (item: FinanceMonth, name: string) =>
    of(item)?.shops.find((shop) => shop.name === name);
  const names = [...new Set(averaged.flatMap((item) => of(item)?.shops ?? []).map((s) => s.name))];
  const changed = names
    .map((name) => {
      const then = shopOf(first, name);
      const now = shopOf(last, name);
      const since = averaged.find((item) => shopOf(item, name));
      return {
        name,
        cents: (now?.cents ?? 0) - (then?.cents ?? 0),
        detail:
          !then && since && now
            ? since === last
              ? `New in ${financeMonthName(last.month)}`
              : `New since ${financeMonthName(since.month)}`
            : !now
              ? `Nothing in ${financeMonthName(last.month)}`
              : `${visits(then?.count ?? 0)} then, ${now.count} now`,
      };
    })
    // Only what moved the same way as the total explains it.
    .filter((shop) => (spent > before ? shop.cents > 0 : shop.cents < 0))
    .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents))
    .slice(0, 3);
  const rest = spent - before - changed.reduce((sum, shop) => sum + shop.cents, 0);
  const usualShops = names
    .map((name) => {
      const count = averaged.reduce((sum, item) => sum + (shopOf(item, name)?.count ?? 0), 0);
      return {
        name,
        cents: Math.round(
          averaged.reduce((sum, item) => sum + (shopOf(item, name)?.cents ?? 0), 0) /
            averaged.length,
        ),
        detail: `${visits(count)} in ${averaged.length} ${averaged.length === 1 ? "month" : "months"}`,
      };
    })
    .sort((a, b) => b.cents - a.cents)
    .filter((shop) => shop.cents > 0)
    .slice(0, 4);
  return {
    name: row.name,
    title: climbs
      ? `${row.name} has gone up every month`
      : falls
        ? `${row.name} has gone down every month`
        : `About ${financeAboutMoney(usual)} a month on ${row.name}`,
    detail:
      climbs || falls
        ? `${financeMonthMoney(usual)} on average, and ${financeMonthMoney(spent)} in ${financeMonthName(last.month)}.`
        : `${financeMonthMoney(spent)} in ${financeMonthName(last.month)}.`,
    values,
    average: usual,
    shops:
      moved && changed.length
        ? {
            title: spent > before ? "Why it went up" : "Why it went down",
            change: true,
            rows: [
              ...changed,
              ...(Math.abs(rest) >= 100
                ? [
                    {
                      name: "Everywhere else",
                      cents: rest,
                      detail: isUsualMonthAmount(rest, 0) ? "About the same" : "Together",
                    },
                  ]
                : []),
            ],
          }
        : usualShops.length
          ? { title: "Where it goes", change: false, rows: usualShops }
          : null,
  };
}

/**
 * A limit that fits what a category really costs, when the one it has was passed again and again.
 * Null when the limit still works, or when the last month was back under it.
 */
export function betterLimit(values: readonly number[], limitCents: number) {
  const passed = values.filter((value) => value > limitCents).length;
  const last = values.at(-1) ?? 0;
  if (limitCents <= 0 || values.length < 3 || passed < 2 || last <= limitCents) return null;
  // The usual size of a month over the limit, so one very large month doesn't set it.
  const over = values.filter((value) => value > limitCents).sort((a, b) => a - b);
  const typical = over[Math.floor((over.length - 1) / 2)] ?? last;
  const step = typical < 20_000 ? 1000 : typical < 100_000 ? 5000 : 10_000;
  return { cents: Math.ceil(typical / step) * step, passed };
}

/** The month a link asks for, when the view has it. */
export const chosenMonth = (view: FinanceMonths | undefined, month: string | undefined) =>
  view?.months.find((item) => item.month === month) ?? null;
