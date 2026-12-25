import type {
  FinanceBudgetAllocation,
  FinanceBudgetBucket,
  FinanceBudgetResource,
  FinanceCategory,
  FinanceIncomeStream,
} from "@personal-os/domain";
import { financeSetupMonthlyCents } from "@personal-os/domain";
import type { IconName } from "../../components/icons";
import { amountCents } from "./budget-write";
import { categoryLabel } from "./category-presentation";
import type { UsualSpending } from "./usual-spending";

/** The part of an editor line that a drag reads and writes. */
export type BudgetLine = {
  rowId: number;
  key: string;
  kind: FinanceBudgetAllocation["kind"];
  /** As typed, such as "600.00". */
  amount: string;
  categoryId: string;
};
export type BudgetRow = {
  id: string;
  name: string;
  kind: "bucket" | "category";
  rowIds: number[];
  cents: number;
  /** What its name alone would not bring up, such as a goal's target. */
  icon?: IconName;
};
/** The lines to show first, and what to call the ones that are not spending. */
export type BudgetLead = {
  title: string;
  rowIds: readonly number[];
  nameOf: (rowId: number) => string | undefined;
};
const written = (cents: number) => (cents / 100).toFixed(2);
export const lineCents = (line: BudgetLine) => amountCents(line.amount) ?? 0;

/** What the spending lines are for, in the plan's order, with a bucket's lines as one row. */
export function budgetRows(
  lines: readonly BudgetLine[],
  buckets: readonly Pick<FinanceBudgetBucket, "id" | "name" | "categories">[],
): BudgetRow[] {
  const rows = new Map<string, BudgetRow>();
  for (const line of lines) {
    if (line.kind !== "spending") continue;
    const bucket = line.categoryId
      ? buckets.find((item) => item.categories.includes(line.categoryId))
      : undefined;
    const id = bucket?.id ?? `line-${line.rowId}`;
    const row = rows.get(id);
    if (row) {
      row.rowIds.push(line.rowId);
      row.cents += lineCents(line);
    } else
      rows.set(id, {
        id,
        name: bucket?.name ?? (categoryLabel(line.key) || "Spending"),
        kind: bucket ? "bucket" : "category",
        rowIds: [line.rowId],
        cents: lineCents(line),
      });
  }
  return [...rows.values()];
}

/** The lines with `cents` for these rows, each keeping its part of the total. */
export function withRowAmount<Line extends BudgetLine>(
  lines: readonly Line[],
  rowIds: readonly number[],
  cents: number,
): Line[] {
  const mine = lines.filter((line) => rowIds.includes(line.rowId));
  const before = mine.reduce((sum, line) => sum + lineCents(line), 0);
  let left = cents;
  const amounts = new Map(
    mine.map((line, index) => {
      const part =
        index === mine.length - 1
          ? left
          : Math.round(before ? (cents * lineCents(line)) / before : cents / mine.length);
      left -= part;
      return [line.rowId, written(part)];
    }),
  );
  return lines.map((line) => ({ ...line, amount: amounts.get(line.rowId) ?? line.amount }));
}

/**
 * The lines with a cushion that takes up whatever the rest leaves, so a drag never needs a second
 * edit to balance. Past the income the cushion is empty and the plan is over.
 */
export function withCushion<Line extends BudgetLine>(
  lines: readonly Line[],
  incomeCents: number,
  empty: () => Line,
): Line[] {
  const cushion = lines.find((line) => line.kind === "buffer");
  const others = lines.reduce(
    (sum, line) => sum + (line.rowId === cushion?.rowId ? 0 : lineCents(line)),
    0,
  );
  const amount = written(Math.max(0, incomeCents - others));
  if (cushion)
    return lines.map((line) => (line.rowId === cushion.rowId ? { ...line, amount } : line));
  return incomeCents > others ? [...lines, { ...empty(), amount }] : [...lines];
}

/** Whole dollars a full bar stands for: a little more than the largest one. */
export const barScale = (rows: readonly Pick<BudgetRow, "cents">[]) =>
  (Math.floor(Math.max(0, ...rows.map((row) => row.cents / 100)) / 50) + 1) * 50;

const ten = (cents: number) => Math.round(cents / 1000) * 10;

/** A first budget from what the person earns and usually spends. Null parts were not known. */
export function firstBudget(
  usual: UsualSpending | null,
  streams: readonly FinanceIncomeStream[],
  categories: readonly Pick<FinanceCategory, "id" | "name">[],
): { resources: FinanceBudgetResource[]; allocations: FinanceBudgetAllocation[] } {
  const names = new Set<string>();
  // Lines are told apart by name, so a second one with the same name gets a number.
  const unique = (name: string) => {
    let key = name;
    for (let count = 2; names.has(key); count += 1) key = `${name} ${count}`;
    names.add(key);
    return key;
  };
  const resources = streams.flatMap((stream): FinanceBudgetResource[] => {
    const cents =
      stream.status === "active"
        ? financeSetupMonthlyCents(Math.round(stream.expectedAmount * 100), stream.cadence)
        : null;
    return cents && cents > 0
      ? [{ key: unique(stream.displayName), kind: "income", amount: cents / 100 }]
      : [];
  });
  names.clear();
  const spent = [...(usual?.byCategory ?? [])].sort(([, a], [, b]) => b - a);
  const allocations = spent.flatMap(([id, cents]): FinanceBudgetAllocation[] => {
    const category = categories.find((item) => item.id === id);
    const amount = ten(cents);
    return category && amount > 0
      ? [{ key: unique(category.name), kind: "spending", categoryId: category.id, amount }]
      : [];
  });
  const rest = ten(
    spent.reduce((sum, [id, cents]) => {
      const named = categories.some((item) => item.id === id);
      return named || cents <= 0 ? sum : sum + cents;
    }, 0),
  );
  if (rest > 0)
    allocations.push({ key: unique("Everything else"), kind: "spending", amount: rest });
  return { resources, allocations };
}
