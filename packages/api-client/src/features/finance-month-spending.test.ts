import { financeSpendingQuerySchema } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  financeMonthSpendingBasis,
  financeMonthSpendingQuery,
  financeMonthSpendingRange,
} from "../client.js";

it("uses the account timezone's calendar month, not the device's", () => {
  const instant = new Date("2026-11-01T02:00:00Z");
  expect(financeMonthSpendingRange("America/Chicago", instant)).toEqual({
    from: "2026-10-01",
    through: "2026-10-31",
  });
  expect(financeMonthSpendingRange("UTC", instant)).toEqual({
    from: "2026-11-01",
    through: "2026-11-30",
  });
});

it.each([
  ["2028-02-10T12:00:00Z", "2028-02-29"],
  ["2027-02-10T12:00:00Z", "2027-02-28"],
  ["2026-12-31T12:00:00Z", "2026-12-31"],
])("ends the month on its last calendar day (%s)", (instant, through) => {
  expect(financeMonthSpendingRange("UTC", new Date(instant)).through).toBe(through);
});

it("requests your share with pending included and refunds subtracted", () => {
  const query = financeMonthSpendingQuery("America/New_York", new Date("2026-12-06T15:00:00Z"));
  expect(financeSpendingQuerySchema.parse(query)).toEqual(query);
  expect(query).toEqual({
    scope: {
      from: "2026-12-01",
      through: "2026-12-31",
      timezone: "America/New_York",
      accountIds: null,
      categoryIds: null,
      basis: "personal_cost",
      includePending: true,
      subtractRefunds: true,
    },
    grouping: "auto",
    includeUncategorized: true,
  });
  expect(financeMonthSpendingBasis).toBe("Your share · includes pending · refunds subtracted");
});
