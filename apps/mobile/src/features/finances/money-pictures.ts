import type { FinanceBudgetAllocation } from "@personal-os/domain";

/** The arithmetic behind the Spending, Plan, Accounts and Cash drawings. Amounts are in dollars. */

/** The sheet covers this much of the bottom of every drawing. */
const covered = 26;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Whole dollars. Half a dollar rounds away from zero, so an amount and its negative match. */
export const wholeAmount = (value: number) => Math.sign(value) * Math.round(Math.abs(value)) || 0;

/** Rounds parts to whole dollars that add up to `total`, giving the spare ones to the largest cents. */
export function wholeParts(amounts: readonly number[], total: number) {
  const parts = amounts.map(Math.floor);
  const order = amounts
    .map((amount, index) => ({ index, cents: amount - Math.floor(amount) }))
    .sort((a, b) => b.cents - a.cents);
  const spare = total - parts.reduce((sum, part) => sum + part, 0);
  for (const { index } of order.slice(0, Math.max(0, spare))) parts[index] += 1;
  return parts;
}

/** Money inside a drawing or its sentence: whole units, because the rows below hold the cents. */
export function wholeMoney(value: number, currency?: string | null) {
  const code = currency || "USD";
  return new Intl.NumberFormat(code === "USD" ? "en-US" : undefined, {
    style: "currency",
    currency: code,
    currencyDisplay: code === "USD" ? "symbol" : "code",
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  })
    .format(wholeAmount(value))
    .replace(/^-/, "−");
}

export type SpendingLevel = {
  /** Where the water stands and, when there is one, where the dotted line runs. */
  water: number;
  line: number | null;
  /** The line's label sits above the water in ink, or under it in white. */
  lineLabel: { y: number; under: boolean } | null;
  spentLabel: { y: number; under: boolean };
};

/**
 * How full the page is. `limit` is the top of the page when there is a budget; otherwise the
 * larger of the two amounts stands at three quarters, so the pair can still be compared.
 */
export function spendingLevel(
  height: number,
  spent: number,
  limit: number | null,
  usual: number | null,
): SpendingLevel | null {
  const full = limit && limit > 0 ? limit : Math.max(spent, usual ?? 0) / 0.75;
  if (!(full > 0) || (!limit && usual === null)) return null;
  const top = 30;
  const bottom = height - covered;
  const at = (value: number) => bottom - clamp(value / full, 0, 1) * (bottom - top);
  const water = at(spent);
  const line = usual === null ? null : at(usual);
  const lineLabel =
    line === null
      ? null
      : line >= water + 24
        ? { y: line + 18 <= bottom - 6 ? line + 18 : line - 7, under: true }
        : { y: Math.min(line - 9, water - 16), under: false };
  if (bottom - water >= 62)
    return { water, line, lineLabel, spentLabel: { y: height - 46, under: true } };
  // Too little water to write on: the amount floats just above it, clear of the dotted line.
  const floating = water - 16;
  const crossed = line !== null && line > floating - 18 && line < floating + 6;
  return {
    water,
    line,
    lineLabel,
    spentLabel: { y: crossed ? (line as number) - 9 : floating, under: false },
  };
}

/** Spending added up day by day, as points across the page. Days still to come stay empty. */
export function spendingClimb(
  bins: readonly { netCents: number; future: boolean }[],
  height: number,
): { x: number; y: number }[] {
  const past = bins.filter((bin) => !bin.future);
  let sum = 0;
  const totals = past.map((bin) => {
    sum += bin.netCents;
    return Math.max(0, sum);
  });
  const most = Math.max(0, ...totals);
  if (!most) return [];
  const floor = height - covered - 34;
  const step = bins.length > 1 ? 390 / (bins.length - 1) : 390;
  const points = totals.map((total, index) => ({
    x: index * step,
    y: floor - (total / most) * (floor - 24),
  }));
  // One day has no climb: it is a level across the page.
  return points.length === 1
    ? [
        { x: 0, y: points[0].y },
        { x: step, y: points[0].y },
      ]
    : points;
}

/** A smooth line through the points that never rises above or dips below its neighbours. */
export function smoothPath(points: readonly { x: number; y: number }[]) {
  return points
    .map((point, index) => {
      const before = points[index - 1];
      if (!before) return `M${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
      const middle = ((before.x + point.x) / 2).toFixed(1);
      return `C${middle} ${before.y.toFixed(1)} ${middle} ${point.y.toFixed(1)} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
    })
    .join(" ");
}

/** A bucket: how full it is, what to say, and whether it is nearly empty of money. */
export function bucketState(spent: number, limit: number | null, share: number | null = null) {
  if (limit === null || !(limit > 0)) {
    const part = share !== null && share > 0 ? clamp(share, 0, 1) : null;
    const percent = part === null ? null : part < 0.01 ? "under 1%" : `${Math.round(part * 100)}%`;
    return {
      fill: part,
      tight: false,
      note: null,
      label: percent ? `${wholeMoney(spent)} · ${percent}` : `${wholeMoney(spent)} spent`,
    };
  }
  const left = limit - spent;
  const over = Math.round(left) < 0;
  const tight = spent / limit > 0.85;
  return {
    fill: clamp(spent / limit, 0, 1),
    tight,
    note: over ? "Over" : tight ? (Math.round(left) === 0 ? "All used" : "Almost gone") : null,
    label: over ? `${wholeMoney(-left)} over` : `${wholeMoney(left)} left`,
  };
}

export type PlanBand = {
  key: "bills" | "everyday" | "goals" | "debt" | "extra";
  label: string;
  amount: number;
};
const bandLabels = [
  ["bills", "Bills"],
  ["everyday", "Everyday"],
  ["debt", "Debt"],
  ["goals", "Goals"],
  ["extra", "Extra"],
] as const;

function bandOf(item: FinanceBudgetAllocation): PlanBand["key"] {
  if (item.kind === "buffer") return "extra";
  if (item.kind === "debt") return "debt";
  if (item.kind === "goal" || item.kind === "savings" || item.group === "saving") return "goals";
  if (item.group === "fixed" || item.setAside || item.obligationId) return "bills";
  return "everyday";
}
/** What the plan's money is for, bills first. A part with nothing in it has no band. */
export function planBands(allocations: readonly FinanceBudgetAllocation[]): PlanBand[] {
  return bandLabels
    .map(([key, label]) => ({
      key,
      label,
      amount: allocations
        .filter((item) => bandOf(item) === key)
        .reduce((sum, item) => sum + item.amount, 0),
    }))
    .filter((band) => band.amount > 0);
}

export type StreamBand = PlanBand & {
  from: number;
  to: number;
  height: number;
  /** Written on the band when it fits, and just below it when the band is thin. */
  text: { y: number; size: number; inside: boolean };
};
/** One stream on the left that parts into bands on the right, each as thick as its amount. */
export function streamBands(bands: readonly PlanBand[], height: number): StreamBand[] {
  const total = bands.reduce((sum, band) => sum + band.amount, 0);
  if (!(total > 0)) return [];
  const top = 6;
  const room = height - covered - top - 6;
  const thin = (thickness: number) => thickness < 15;
  const gapAfter = (thickness: number) => (thin(thickness) ? 21 : 13);
  // Gaps depend on thickness and thickness on the gaps left over, so settle it in a few passes.
  let scale = room / total;
  for (let pass = 0; pass < 6; pass++) {
    const gaps = bands.reduce((sum, band, index) => {
      const thickness = band.amount * scale;
      return sum + (index < bands.length - 1 || thin(thickness) ? gapAfter(thickness) : 0);
    }, 0);
    scale = Math.min(scale, (room - gaps) / total);
  }
  let from = top + (room - total * scale) / 2;
  let to = top;
  return bands.map((band) => {
    const thickness = Math.max(2, band.amount * scale);
    const size = thickness >= 20 ? 14.5 : 12;
    const placed = {
      ...band,
      from,
      to,
      height: thickness,
      text: thin(thickness)
        ? { y: to + thickness + 14, size: 12, inside: false }
        : { y: to + thickness / 2 + size * 0.35, size, inside: true },
    };
    from += thickness;
    to += thickness + gapAfter(thickness);
    return placed;
  });
}

export type LayerInput = {
  key: "cash" | "investing" | "retirement" | "other";
  label: string;
  amount: number;
};
export type NetWorthDrawing = {
  ground: number;
  layers: (LayerInput & { y: number; height: number; written: boolean })[];
  owed: { height: number; labelY: number; inside: boolean } | null;
};
/** What is owned stacks up from the ground, and what is owed goes below it, on one scale. */
export function netWorthLayers(
  owned: readonly LayerInput[],
  owed: number,
  height: number,
): NetWorthDrawing | null {
  const layers = owned.filter((layer) => layer.amount > 0);
  const assets = layers.reduce((sum, layer) => sum + layer.amount, 0);
  const debt = Math.max(0, owed);
  if (!(assets + debt > 0)) return null;
  const top = 8;
  const label = debt ? 24 : 6;
  const room = height - covered - top - label;
  const depth = debt ? clamp((debt / (assets + debt)) * room, 4, room) : 0;
  const ground = top + room - depth;
  let y = ground;
  return {
    ground,
    // The first layer is the top of the stack, so it is placed last.
    layers: [...layers]
      .reverse()
      .map((layer) => {
        const thickness = (layer.amount / assets) * (ground - top);
        y -= thickness;
        return { ...layer, y, height: thickness, written: thickness >= 19 };
      })
      .reverse(),
    owed: debt
      ? depth >= 24
        ? { height: depth, labelY: ground + depth / 2 + 5, inside: true }
        : { height: depth, labelY: ground + depth + 17, inside: false }
      : null,
  };
}

/**
 * Block heights by share. Every block keeps room for its words, and none grows past `most`, so the
 * smallest and largest are not to scale; each block also says its share.
 */
export function cashBlockHeights(amounts: readonly number[], total = 404, least = 68, most = 150) {
  const sum = amounts.reduce((all, amount) => all + Math.max(0, amount), 0);
  const spare = Math.max(sum ? 140 : 0, total - amounts.length * least);
  return amounts.map((amount) =>
    Math.min(most, Math.round(least + (sum ? (Math.max(0, amount) / sum) * spare : 0))),
  );
}

/** Charges under one readable shop name, largest first. */
export function shopTotals(
  charges: readonly { transactionId: string; netCents: number }[],
  transactions: readonly { id: string; merchant: string }[],
) {
  const names = new Map(transactions.map((item) => [item.id, item.merchant.trim()]));
  const shops = new Map<string, { name: string; cents: number; visits: Set<string> }>();
  for (const charge of charges) {
    const name = names.get(charge.transactionId);
    if (!name) continue;
    const key = name.toLowerCase();
    const shop = shops.get(key) ?? { name, cents: 0, visits: new Set<string>() };
    shop.cents += charge.netCents;
    shop.visits.add(charge.transactionId);
    shops.set(key, shop);
  }
  return [...shops.values()]
    .map((shop) => ({ name: shop.name, cents: shop.cents, visits: shop.visits.size }))
    .sort((a, b) => b.cents - a.cents);
}

/** "about half", for a part of a whole; null when it is not a part of it. */
export function shareWords(part: number) {
  if (!(part > 0) || part > 1) return null;
  if (part < 0.01) return "less than 1%";
  if (part === 1) return "all";
  if (part >= 0.95) return "almost all";
  const near = [
    [0.25, "a quarter"],
    [1 / 3, "a third"],
    [0.5, "half"],
    [2 / 3, "two thirds"],
    [0.75, "three quarters"],
  ] as const;
  const close = near.find(([value]) => Math.abs(part - value) <= 0.03);
  return `about ${close ? close[1] : `${Math.round(part * 100)}%`}`;
}

/** "$38 left for Dining", or how far past its limit it is. */
export const roomWords = (left: number, name: string) =>
  Math.round(left) < 0
    ? `${wholeMoney(-left)} over for ${name}`
    : `${wholeMoney(left)} left for ${name}`;

/** Today's place in a budget month, or null for a month that is not the current one. */
export function monthProgress(month: string, today: string) {
  if (today.slice(0, 7) !== month) return null;
  const days = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const day = Number(today.slice(8, 10));
  return { part: day / days, daysLeft: days - day + 1 };
}

/** An English month name, `offset` months after the one a date or month is in. */
export const monthName = (date: string, offset = 0) =>
  new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + offset, 1, 12))
    // The rest of the sentence is English, so the month is too.
    .toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
