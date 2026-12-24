import { describe, expect, it } from "vitest";
import { chargeKind, detectBill, expectedBillAmount } from "./bill-detection.js";

type Charge = Parameters<typeof chargeKind>[0];

function charge(transactionDate: string, amount: number, over: Partial<Charge> = {}): Charge {
  return {
    accountId: "account",
    amount,
    category: null,
    categorySource: "provider",
    id: `${transactionDate}-${amount}`,
    merchant: "Example Co",
    providerCategory: null,
    providerCategoryDetailed: null,
    reconciliationStatus: "unmatched",
    transactionDate,
    transferGroupId: null,
    ...over,
  } as Charge;
}
const series = (dates: string[], amount: number | number[], over: Partial<Charge> = {}) =>
  dates.map((date, index) =>
    charge(date, typeof amount === "number" ? amount : (amount[index] as number), over),
  );
const fifths = ["2026-02-05", "2026-03-05", "2026-04-05", "2026-05-05", "2026-06-05"];

describe("what counts as a bill", () => {
  it("finds a steady monthly charge and a subscription", () => {
    expect(detectBill(series(fifths, 4_200), "2026-06-20")).toMatchObject({
      kind: "bill",
      cadence: { cadence: "monthly", regular: true },
    });
    expect(
      detectBill(series(fifths, 1_100, { category: "Subscriptions" }), "2026-06-20"),
    ).toMatchObject({ kind: "subscription" });
  });

  it("lets a utility bill change its amount but nothing else", () => {
    const amounts = [6_100, 9_800, 12_500, 7_400, 5_200];
    expect(
      detectBill(series(fifths, amounts, { providerCategory: "RENT_AND_UTILITIES" }), "2026-06-20")
        ?.rows,
    ).toHaveLength(5);
    expect(detectBill(series(fifths, amounts), "2026-06-20")).toBeNull();
  });

  it("ignores habits, even ones that land on a schedule", () => {
    const weekly = ["2026-05-08", "2026-05-15", "2026-05-22", "2026-05-29", "2026-06-05"];
    for (const providerCategory of ["FOOD_AND_DRINK", "TRANSPORTATION", "MEDICAL"]) {
      expect(detectBill(series(weekly, 2_000, { providerCategory }), "2026-06-07")).toBeNull();
      expect(
        detectBill(
          series(fifths, [1_900, 2_400, 2_100, 2_250, 1_800], { providerCategory }),
          "2026-06-07",
        ),
      ).toBeNull();
    }
  });

  it("finds an identical monthly charge from a company the bank labels as shopping", () => {
    const over = { providerCategory: "GENERAL_MERCHANDISE" };
    const mixed = [...series(fifths, 1_250, over), charge("2026-05-20", 6_310, over)].toSorted(
      (left, right) => left.transactionDate.localeCompare(right.transactionDate),
    );
    const found = detectBill(mixed, "2026-06-20");
    expect(found).toMatchObject({ kind: "subscription", cadence: { cadence: "monthly" } });
    expect(found?.rows.every((row) => row.amount === 1_250)).toBe(true);
    // Banks label some memberships as food. Only a sorted category rules one out.
    expect(
      detectBill(series(fifths, 1_250, { providerCategory: "FOOD_AND_DRINK" }), "2026-06-20"),
    ).toMatchObject({ kind: "subscription" });
    expect(detectBill(series(fifths, 1_250, { category: "Groceries" }), "2026-06-20")).toBeNull();
    // Three in a row can still be chance.
    expect(detectBill(series(fifths.slice(2), 1_250, over), "2026-06-20")).toBeNull();
  });

  it("ignores money moved and cards paid off", () => {
    expect(detectBill(series(fifths, 5_000, { category: "Transfers" }), "2026-06-20")).toBeNull();
    expect(detectBill(series(fifths, 5_000, { merchant: "Venmo" }), "2026-06-20")).toBeNull();
    expect(detectBill(series(fifths, 5_000, { transferGroupId: "pair" }), "2026-06-20")).toBeNull();
    expect(
      detectBill(
        series(fifths, 5_000, {
          providerCategory: "LOAN_PAYMENTS",
          providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
        }),
        "2026-06-20",
      ),
    ).toBeNull();
  });

  it("finds rent paid by hand on drifting days, at its latest amount", () => {
    const rent = series(
      ["2026-01-02", "2026-02-09", "2026-03-01", "2026-04-11", "2026-05-03", "2026-06-10"],
      150_000,
      { category: "Rent", merchant: "Example Landlord" },
    );
    const found = detectBill(
      [charge("2025-12-01", 40_000, { category: "Rent" }), ...rent],
      "2026-06-20",
    );
    expect(found?.cadence.cadence).toBe("monthly");
    expect(found?.rows.at(-1)?.amount).toBe(150_000);
  });

  it("expects the new price once a price change has repeated", () => {
    const amounts = (values: number[]) => values.map((amount) => ({ amount }));
    expect(expectedBillAmount(amounts([1_000, 1_000, 1_000]))).toBe(1_000);
    expect(expectedBillAmount(amounts([90_000, 90_000, 110_000, 110_000]))).toBe(110_000);
    expect(expectedBillAmount(amounts([6_000, 9_000, 12_000]))).toBe(9_000);
    expect(expectedBillAmount([])).toBe(0);
  });

  it("keeps a bill through a price change", () => {
    const changed = series(
      [...fifths.slice(0, 4), "2026-06-05", "2026-07-05"],
      [10_000, 10_000, 10_000, 10_000, 11_000, 11_000],
    );
    const found = detectBill(changed, "2026-07-06");
    expect(found).toMatchObject({ cadence: { cadence: "monthly" } });
    expect(expectedBillAmount(found?.rows ?? [])).toBe(11_000);
    // The first charge at the new price is enough once the old price had a record.
    expect(detectBill(changed.slice(0, 5), "2026-07-01")?.rows).toHaveLength(5);
    // Other charges from the same company stay out of it.
    const mixed = [...changed, charge("2026-05-20", 2_300)].toSorted((left, right) =>
      left.transactionDate.localeCompare(right.transactionDate),
    );
    expect(detectBill(mixed, "2026-07-06")?.rows).toHaveLength(6);
    // A subscription the bank calls shopping.
    const shopping = { providerCategory: "GENERAL_MERCHANDISE" };
    expect(
      detectBill(series(fifths, [999, 999, 999, 999, 1_299], shopping), "2026-06-20")?.rows,
    ).toHaveLength(5);
    // A different amount each time, or a jump to something else entirely, is no price change.
    expect(
      detectBill(series(fifths, [5_000, 6_000, 7_500, 6_200, 9_000]), "2026-06-20"),
    ).toBeNull();
    expect(
      detectBill(series(fifths, [5_000, 5_000, 5_000, 5_000, 20_000]), "2026-07-01"),
    ).toBeNull();
  });

  it("drops a bill that stopped, and keeps one that is only a little late", () => {
    const rows = series(fifths, 4_200);
    expect(detectBill(rows, "2026-07-12")).not.toBeNull();
    expect(detectBill(rows, "2026-07-20")).toBeNull();
  });

  it("finds a yearly charge from two matching ones", () => {
    const yearly = series(["2025-03-04", "2026-03-04"], 12_000);
    expect(detectBill(yearly, "2026-06-01")).toMatchObject({ cadence: { cadence: "yearly" } });
    expect(detectBill(yearly, "2027-04-01")).toBeNull();
    expect(detectBill([...yearly, charge("2026-05-01", 900)], "2026-06-01")).toBeNull();
    expect(detectBill(series(["2026-01-04", "2026-03-04"], 12_000), "2026-06-01")).toBeNull();
  });

  it("has nothing to say about no charges or a single one", () => {
    expect(detectBill([], "2026-06-20")).toBeNull();
    expect(detectBill([charge("2026-06-05", 900)], "2026-06-20")).toBeNull();
  });

  it("trusts a chosen category over the bank's label", () => {
    expect(
      chargeKind(charge("2026-06-05", 1, { category: "Insurance", providerCategory: "MEDICAL" })),
    ).toBe("obligation");
    expect(
      chargeKind(
        charge("2026-06-05", 1, { category: "Dining", providerCategory: "RENT_AND_UTILITIES" }),
      ),
    ).toBe("everyday");
    expect(
      chargeKind(
        charge("2026-06-05", 1, {
          providerCategoryDetailed: "PERSONAL_CARE_GYMS_AND_FITNESS_CENTERS",
        }),
      ),
    ).toBe("other");
  });
});
