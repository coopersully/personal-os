import { describe, expect, it } from "vitest";
import { getDefaultWorkspacePreferences } from "../workspace-settings.js";
import {
  attributeFinanceCategorySpending,
  type FinanceRolloverClose,
  type FinanceRolloverInput,
  type FinanceRolloverLineInput,
  type FinanceRolloverSettings,
  financeBudgetLineIdentity,
  financeCheckInDayIndex,
  financeRolloverCarryIn,
  financeRolloverLineClass,
  financeRolloverSettings,
  financeRolloverSpend,
  projectFinanceRollover,
  projectFinanceRolloverChain,
} from "./rollover.js";

const goalA = "00000000-0000-4000-8000-00000000000a";
const goalB = "00000000-0000-4000-8000-00000000000b";
const goalC = "00000000-0000-4000-8000-00000000000c";
const defaults = financeRolloverSettings(getDefaultWorkspacePreferences("finances"));
const settings = (changes: Partial<FinanceRolloverSettings> = {}) => ({ ...defaults, ...changes });

const rent: FinanceRolloverLineInput = {
  key: "Rent",
  kind: "spending",
  group: "fixed",
  budgetedCents: 150_000,
  spentCents: 150_000,
};
const insurance: FinanceRolloverLineInput = {
  key: "Car insurance set-aside",
  kind: "spending",
  group: "fixed",
  setAside: true,
  budgetedCents: 10_000,
};
const groceries: FinanceRolloverLineInput = {
  key: "Groceries",
  kind: "spending",
  group: "flexible",
  budgetedCents: 40_000,
  spentCents: 30_000,
};
const dining: FinanceRolloverLineInput = {
  key: "Dining",
  kind: "spending",
  group: "flexible",
  budgetedCents: 20_000,
  spentCents: 20_000,
};
const goal = (
  key: string,
  goalId: string,
  priority: "low" | "medium" | "high",
  cents: number,
): FinanceRolloverLineInput => ({
  key,
  kind: "goal",
  group: "saving",
  goalId,
  goalPriority: priority,
  budgetedCents: cents,
});
const buffer: FinanceRolloverLineInput = { key: "Buffer", kind: "buffer", budgetedCents: 5_000 };

/** Every cent is accounted for: available − spent − committed + uncovered = carried + leftover. */
function expectConserved(input: FinanceRolloverInput, close: FinanceRolloverClose) {
  const available = close.lines.reduce((total, line) => total + line.availableCents, 0);
  const spent = close.lines.reduce((total, line) => total + line.spentCents, 0);
  const committed = close.lines.reduce((total, line) => total + line.committedCents, 0);
  expect(
    available +
      (input.unplacedCarryInCents ?? 0) -
      spent -
      committed -
      (input.unbudgetedSpentCents ?? 0) +
      close.uncoveredCents,
  ).toBe(close.carryOutCents + close.leftover.cents);
  expect(close.coveredCents + close.uncoveredCents).toBe(close.overrunCents);
  expect(close.coverage.reduce((total, row) => total + row.cents, 0)).toBe(close.coveredCents);
  expect(close.overruns.reduce((total, row) => total + row.cents, 0)).toBe(close.overrunCents);
  for (const line of close.lines) {
    expect(line.leftCents).toBe(line.carryOutCents + line.toLeftoverCents);
    expect(line.leftCents).toBeGreaterThanOrEqual(0);
  }
}

function close(input: FinanceRolloverInput) {
  const result = projectFinanceRollover(input);
  expectConserved(input, result);
  return result;
}
const line = (result: FinanceRolloverClose, key: string) =>
  result.lines.find((row) => row.key === key);

describe("rollover settings", () => {
  it("defaults to flexible reset, goals and set-asides carried, leftover to savings", () => {
    expect(defaults).toEqual({
      flexible: "reset",
      goals: "carry_over",
      setAsides: "carry_over",
      leftover: "savings",
      leftoverGoalId: null,
      overrun: "lowest_priority_first",
      checkInDay: "sunday",
    });
    expect(financeCheckInDayIndex("sunday")).toBe(0);
    expect(financeCheckInDayIndex("saturday")).toBe(6);
  });

  it("classes lines by kind, group and the set-aside marker", () => {
    expect(financeRolloverLineClass(rent)).toBe("bill");
    expect(financeRolloverLineClass(insurance)).toBe("set_aside");
    expect(financeRolloverLineClass(groceries)).toBe("flexible");
    expect(financeRolloverLineClass({ kind: "spending" })).toBe("flexible");
    expect(financeRolloverLineClass({ kind: "goal", goalId: goalA })).toBe("goal");
    expect(financeRolloverLineClass({ kind: "savings", goalId: goalA })).toBe("goal");
    expect(financeRolloverLineClass({ kind: "savings" })).toBe("committed");
    expect(financeRolloverLineClass({ kind: "debt" })).toBe("committed");
    expect(financeRolloverLineClass({ kind: "buffer" })).toBe("buffer");
  });
});

describe("projectFinanceRollover", () => {
  it("resets flexible lines and carries goals and set-asides by default", () => {
    const input = {
      lines: [rent, insurance, groceries, goal("Trip", goalA, "medium", 20_000), buffer],
      settings: defaults,
      activeGoalIds: [goalA],
    };
    const result = close(input);
    expect(line(result, "Groceries")).toMatchObject({ leftCents: 10_000, carryOutCents: 0 });
    expect(line(result, "Car insurance set-aside")).toMatchObject({ carryOutCents: 10_000 });
    expect(line(result, "Trip")).toMatchObject({ carryOutCents: 20_000 });
    expect(line(result, "Buffer")).toMatchObject({ toLeftoverCents: 5_000 });
    expect(result.leftover).toEqual({
      destination: "savings",
      goalId: null,
      cents: 15_000,
      fellBack: false,
    });
  });

  it("follows the opposite settings when the person changes them", () => {
    const input = {
      lines: [insurance, groceries, goal("Trip", goalA, "medium", 20_000)],
      settings: settings({ flexible: "carry_over", goals: "reset", setAsides: "reset" }),
      activeGoalIds: [goalA],
    };
    const result = close(input);
    expect(line(result, "Groceries")?.carryOutCents).toBe(10_000);
    expect(line(result, "Car insurance set-aside")?.carryOutCents).toBe(0);
    expect(line(result, "Trip")?.carryOutCents).toBe(0);
    expect(result.leftover.cents).toBe(30_000);
  });

  it("adds carried-in money to what a line can spend", () => {
    const input = {
      lines: [{ ...insurance, carriedInCents: 50_000, spentCents: 60_000 }],
      settings: defaults,
      activeGoalIds: [],
    };
    const result = close(input);
    expect(line(result, "Car insurance set-aside")).toMatchObject({
      availableCents: 60_000,
      overrunCents: 0,
      leftCents: 0,
    });
  });

  it("sends leftover to the chosen goal, or to savings and says so when it's gone", () => {
    const input = {
      lines: [groceries],
      settings: settings({ leftover: "goal", leftoverGoalId: goalA }),
      activeGoalIds: [goalA],
    };
    expect(close(input).leftover).toEqual({
      destination: "goal",
      goalId: goalA,
      cents: 10_000,
      fellBack: false,
    });
    expect(close({ ...input, activeGoalIds: [] }).leftover).toEqual({
      destination: "savings",
      goalId: null,
      cents: 10_000,
      fellBack: true,
    });
    expect(
      close({ ...input, settings: settings({ leftover: "goal", leftoverGoalId: null }) }).leftover
        .fellBack,
    ).toBe(true);
  });

  it("gives way buffer first, then flexible, then goals low to high", () => {
    const input = {
      lines: [
        { ...rent, spentCents: 230_000 },
        groceries,
        goal("High", goalA, "high", 10_000),
        goal("Low", goalB, "low", 10_000),
        goal("Medium", goalC, "medium", 10_000),
        buffer,
      ],
      settings: defaults,
      activeGoalIds: [goalA, goalB, goalC],
    };
    const result = close(input);
    expect(result.overrunCents).toBe(80_000);
    expect(result.coverage.map((row) => [row.key, row.cents])).toEqual([
      ["Buffer", 5_000],
      ["Groceries", 10_000],
      ["Low", 10_000],
      ["Medium", 10_000],
      ["High", 10_000],
    ]);
    expect(result.uncoveredCents).toBe(35_000);
    expect(line(result, "Rent")?.overrunCents).toBe(80_000);
  });

  it("never touches bills or set-asides, and protects goals when asked", () => {
    const input = {
      lines: [
        { ...dining, spentCents: 50_000 },
        { ...rent, spentCents: 100_000 },
        insurance,
        goal("Trip", goalA, "low", 20_000),
      ],
      settings: settings({ overrun: "protect_goals" }),
      activeGoalIds: [goalA],
    };
    const result = close(input);
    expect(result.coverage).toEqual([]);
    expect(result.uncoveredCents).toBe(30_000);
    expect(line(result, "Rent")?.gaveWayCents).toBe(0);
    expect(line(result, "Car insurance set-aside")?.carryOutCents).toBe(10_000);
    expect(line(result, "Trip")?.carryOutCents).toBe(20_000);
    // Unspent rent is not money any line can borrow; it goes to the leftover destination.
    expect(result.leftover.cents).toBe(50_000);
  });

  it("covers unbudgeted spending, uses unplaced carry first, and counts unbudgeted refunds", () => {
    const input = {
      lines: [groceries, buffer],
      settings: defaults,
      activeGoalIds: [],
      unbudgetedSpentCents: 8_000,
      unplacedCarryInCents: 3_000,
    };
    const result = close(input);
    expect(result.coverage.map((row) => [row.source, row.key, row.cents])).toEqual([
      ["unplaced_carry", null, 3_000],
      ["line", "Buffer", 5_000],
    ]);
    expect(result.overruns).toEqual([
      {
        source: "unbudgeted",
        key: null,
        identity: null,
        label: "Unbudgeted spending",
        cents: 8_000,
      },
    ]);
    expect(result.leftover.cents).toBe(10_000);
    const refund = close({ ...input, unbudgetedSpentCents: -2_000 });
    expect(refund.leftover.cents).toBe(20_000);
    expect(refund.overruns).toEqual([]);
  });

  it("covers an overrun with a net refund no line budgets for before any line gives way", () => {
    const result = close({
      lines: [{ ...dining, spentCents: 25_000, carriedInCents: 0 }, buffer],
      settings: defaults,
      activeGoalIds: [],
      unbudgetedSpentCents: -6_000,
    });
    expect(line(result, "Dining")?.overrunCents).toBe(5_000);
    expect(result.coverage.map((row) => [row.source, row.key, row.cents])).toEqual([
      ["unplaced_carry", null, 5_000],
    ]);
    expect(line(result, "Buffer")?.gaveWayCents).toBe(0);
    expect(result).toMatchObject({ uncoveredCents: 0, unplacedCarryInCents: 0 });
  });

  it("uses committed lines in full and never carries a negative amount", () => {
    const input = {
      lines: [
        { key: "Card payment", kind: "debt", budgetedCents: 20_000 },
        { key: "Emergency", kind: "savings", budgetedCents: 10_000 },
        { ...dining, spentCents: 25_000, carriedInCents: 0 },
      ] satisfies FinanceRolloverLineInput[],
      settings: settings({ flexible: "carry_over" }),
      activeGoalIds: [],
    };
    const result = close(input);
    expect(line(result, "Card payment")?.committedCents).toBe(20_000);
    expect(line(result, "Dining")).toMatchObject({ overrunCents: 5_000, carryOutCents: 0 });
    expect(result.uncoveredCents).toBe(5_000);
    expect(result.carryOutCents).toBe(0);
  });

  it("rejects fractional or negative money", () => {
    expect(() =>
      projectFinanceRollover({
        lines: [{ ...groceries, budgetedCents: 1.5 }],
        settings: defaults,
        activeGoalIds: [],
      }),
    ).toThrow(RangeError);
    expect(() =>
      projectFinanceRollover({
        lines: [{ ...groceries, carriedInCents: -1 }],
        settings: defaults,
        activeGoalIds: [],
      }),
    ).toThrow(RangeError);
  });

  it("conserves every cent across many mixed months", () => {
    let seed = 7;
    const next = (max: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed % max;
    };
    const kinds = [rent, insurance, groceries, dining, buffer];
    for (let run = 0; run < 200; run += 1) {
      const lines: FinanceRolloverLineInput[] = kinds.map((row) => ({
        ...row,
        budgetedCents: next(50_000),
        carriedInCents: next(3) ? 0 : next(20_000),
        spentCents: next(80_000) - 5_000,
      }));
      lines.push({ ...goal("Goal", goalA, "high", next(20_000)), carriedInCents: next(5_000) });
      close({
        lines,
        settings: settings({
          flexible: next(2) ? "reset" : "carry_over",
          overrun: next(2) ? "protect_goals" : "lowest_priority_first",
          leftover: next(2) ? "savings" : "goal",
          leftoverGoalId: goalA,
        }),
        activeGoalIds: next(2) ? [goalA] : [],
        unbudgetedSpentCents: next(10_000) - 2_000,
        unplacedCarryInCents: next(4_000),
      });
    }
  });
});

describe("attributeFinanceCategorySpending", () => {
  const rows = [
    { lineClass: "flexible" as const, availableCents: 5_000 },
    { lineClass: "set_aside" as const, availableCents: 60_000 },
    { lineClass: "bill" as const, availableCents: 2_000 },
  ];
  it("fills bills, then flexible, then set-asides, leaving overrun on the flexible line", () => {
    expect(attributeFinanceCategorySpending(rows, 4_000)).toEqual([2_000, 0, 2_000]);
    expect(attributeFinanceCategorySpending(rows, 60_000)).toEqual([5_000, 53_000, 2_000]);
    expect(attributeFinanceCategorySpending(rows, 70_000)).toEqual([8_000, 60_000, 2_000]);
    expect(attributeFinanceCategorySpending(rows, -1_000)).toEqual([-1_000, 0, 0]);
    expect(attributeFinanceCategorySpending([], 1_000)).toEqual([]);
    // With nothing else budgeting the category, the set-aside holds the overrun.
    expect(
      attributeFinanceCategorySpending([{ lineClass: "set_aside", availableCents: 1_000 }], 1_500),
    ).toEqual([1_500]);
  });
});

describe("financeRolloverSpend with set-asides linked to their bills", () => {
  const setAside = (key: string, categoryId?: string): FinanceRolloverLineInput => ({
    key,
    kind: "spending",
    group: "fixed",
    setAside: true,
    budgetedCents: 10_000,
    ...(categoryId ? { categoryId } : {}),
  });
  const flexible: FinanceRolloverLineInput = {
    key: "Shopping",
    kind: "spending",
    group: "flexible",
    categoryId: "shopping",
    budgetedCents: 5_000,
  };

  it("meets a set-aside with no category through its bill's payments", () => {
    const result = financeRolloverSpend(
      [setAside("Car insurance set-aside"), flexible],
      new Map<string | null, number>([
        ["insurance", 96_000],
        ["shopping", 4_000],
      ]),
      new Map([["Car insurance set-aside", [{ categoryId: "insurance", cents: 96_000 }]]]),
    );
    expect(result.lines.map((line) => line.spentCents)).toEqual([96_000, 4_000]);
    // The payment left its category, so it isn't counted again as unbudgeted spending.
    expect(result.unbudgetedSpentCents).toBe(0);
  });

  it("keeps everyday overspending on the flexible line, away from a linked set-aside", () => {
    const result = financeRolloverSpend(
      [setAside("Prime set-aside", "shopping"), flexible],
      new Map<string | null, number>([["shopping", 20_000]]),
      new Map([["Prime set-aside", []]]),
    );
    expect(result.lines.map((line) => line.spentCents)).toEqual([0, 20_000]);
    expect(result.unbudgetedSpentCents).toBe(0);
  });
});

describe("projectFinanceRolloverChain", () => {
  const plain = ({ carriedInCents: _c, spentCents: _s, ...row }: FinanceRolloverLineInput) => row;
  const ins = { ...insurance, categoryId: "insurance" };
  const groc = { ...groceries, categoryId: "groceries" };
  const spending = (entries: [string | null, number][]) => new Map(entries);

  it("spends by category, counts unbudgeted spending, and carries into the same line", () => {
    const { months, carry } = projectFinanceRolloverChain({
      months: [
        {
          month: "2026-10",
          budget: { id: "a", version: 1 },
          lines: [plain(ins), plain(groc)],
          spendingByCategory: spending([
            ["groceries", 30_000],
            [null, 2_000],
            ["travel", 1_000],
          ]),
        },
        {
          month: "2026-11",
          budget: { id: "b", version: 1 },
          lines: [plain(ins), plain(groc)],
          spendingByCategory: spending([["insurance", 5_000]]),
        },
      ],
      settings: defaults,
      activeGoalIds: [],
    });
    const october = months[0]?.close;
    expect(october?.unbudgetedSpentCents).toBe(3_000);
    expect(october?.lines.find((row) => row.key === "Groceries")).toMatchObject({
      spentCents: 30_000,
      gaveWayCents: 3_000,
      toLeftoverCents: 7_000,
    });
    const november = months[1]?.close;
    expect(november?.lines.find((row) => row.key === insurance.key)).toMatchObject({
      carriedInCents: 10_000,
      spentCents: 5_000,
      carryOutCents: 15_000,
    });
    const placed = financeRolloverCarryIn(carry, [plain(ins), plain(dining)]);
    expect(placed.lines.map((row) => row.carriedInCents)).toEqual([15_000, 0]);
    expect(financeRolloverCarryIn(carry, [plain(dining)]).unplacedCarryInCents).toBe(15_000);
  });

  it("starts fresh after a month with no budget and moves goal leftover to its line", () => {
    const { months, carry } = projectFinanceRolloverChain({
      months: [
        {
          month: "2026-09",
          budget: { id: "a", version: 1 },
          lines: [plain(ins)],
          spendingByCategory: spending([]),
        },
        { month: "2026-10", budget: null, lines: null, spendingByCategory: spending([]) },
        {
          month: "2026-11",
          budget: { id: "c", version: 1 },
          lines: [plain(ins), plain(groc)],
          spendingByCategory: spending([["groceries", 30_000]]),
        },
      ],
      settings: settings({ leftover: "goal", leftoverGoalId: goalA }),
      activeGoalIds: [goalA],
    });
    expect(months[1]).toMatchObject({ state: "no_budget", unplacedCarryInCents: 10_000 });
    expect(months[2]?.close?.lines[0]?.carriedInCents).toBe(0);
    const trip = goal("Trip", goalA, "low", 1_000);
    const placed = financeRolloverCarryIn(carry, [plain(trip), plain(trip)]);
    // Two lines for one goal get its carry once.
    expect(placed.lines.map((row) => row.carriedInCents)).toEqual([10_000, 0]);
    // Without a line for the goal, its leftover already went there and isn't placed again.
    expect(financeRolloverCarryIn(carry, [plain(ins)]).unplacedCarryInCents).toBe(0);
  });
});

describe("rollover edges", () => {
  it("lets same-priority goals give way in key order and refuses fractional cents", () => {
    const result = projectFinanceRollover({
      lines: [
        goal("Zeta goal", goalA, "medium", 5_000),
        goal("Alpha goal", goalB, "medium", 5_000),
      ],
      settings: settings({ overrun: "lowest_priority_first" }),
      activeGoalIds: [goalA, goalB],
      unbudgetedSpentCents: 7_000,
    });
    expect(result.coverage.map((row) => row.key)).toEqual(["Alpha goal", "Zeta goal"]);
    expect(() =>
      projectFinanceRollover({
        lines: [],
        settings: defaults,
        activeGoalIds: [],
        unbudgetedSpentCents: 1.5,
      }),
    ).toThrow("Unbudgeted spending must be a whole number of cents.");
  });

  it("keeps lines of one kind in their given order and takes payments from an unlisted category", () => {
    expect(
      attributeFinanceCategorySpending(
        [
          { lineClass: "flexible", availableCents: 1_000 },
          { lineClass: "flexible", availableCents: 1_000 },
        ],
        1_500,
      ),
    ).toEqual([1_000, 500]);
    const aside: FinanceRolloverLineInput = {
      key: "Aside",
      kind: "spending",
      group: "fixed",
      setAside: true,
      budgetedCents: 1_000,
    };
    const result = financeRolloverSpend(
      [aside],
      new Map<string | null, number>(),
      new Map([["Aside", [{ categoryId: "elsewhere", cents: 800 }]]]),
    );
    expect(result.lines[0]?.spentCents).toBe(800);
    expect(result.unbudgetedSpentCents).toBe(-800);
  });
});

it("identifies renewals by bill and ordinary lines by category and role", () => {
  expect(financeBudgetLineIdentity({ ...insurance, obligationId: goalA })).toBe(`bill:${goalA}`);
  expect(financeBudgetLineIdentity({ ...insurance, obligationId: goalB })).toBe(`bill:${goalB}`);
  expect(financeBudgetLineIdentity(insurance)).toBeNull();
  expect(financeBudgetLineIdentity({ ...groceries, categoryId: goalA })).toBe(
    `category:flexible:${goalA}`,
  );
  expect(financeBudgetLineIdentity({ ...rent, categoryId: goalA })).toBe(`category:bill:${goalA}`);
});

describe("posted close history", () => {
  it("carries a frozen close beyond the read window without using today's goal order", () => {
    const dec = {
      month: "2026-12",
      budget: { id: "dec", version: 1 },
      lines: [goal("A", goalA, "low", 2000), goal("B", goalB, "high", 2000)],
      spendingByCategory: new Map([[null, 1500]]),
    };
    const options = { settings: defaults, activeGoalIds: [goalA, goalB] };
    const prior = projectFinanceRolloverChain({ months: [dec], ...options }).months[0]?.close;
    if (!prior) throw new Error("Expected a December close");
    const january = {
      month: "2027-01",
      budget: { id: "jan", version: 2 },
      lines: [goal("A", goalA, "high", 2000), goal("B", goalB, "low", 2000)],
      spendingByCategory: new Map([[null, 1000]]),
    };
    const next = projectFinanceRolloverChain({
      months: [january],
      openingClose: prior,
      ...options,
    });
    expect(
      next.months[0]?.close?.lines.map((row) => [row.carriedInCents, row.carryOutCents]),
    ).toEqual([
      [500, 2500],
      [2000, 3000],
    ]);
  });
});
