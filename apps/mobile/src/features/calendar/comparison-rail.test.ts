import { parseLocalDate } from "@personal-os/domain";
import { expect, it } from "vitest";
import { comparisonRail } from "./comparison-rail";

const home = "America/New_York";
it("uses actual local dates across midnight without changing the home day", () => {
  expect(comparisonRail(parseLocalDate("2026-03-15"), home, "Asia/Tokyo")[23]).toMatchObject({
    hour: 23,
    readings: [{ date: "2026-03-16", clock: "12:00 GMT+9" }],
  });
});
it("resolves different DST transition weeks rather than applying one offset", () => {
  const labels = ["2026-03-01", "2026-03-15", "2026-03-29"].map(
    (date) => comparisonRail(parseLocalDate(date), home, "Europe/London")[9]?.readings[0]?.clock,
  );
  expect(labels).toEqual(["14:00 GMT", "13:00 GMT", "14:00 GMT+1"]);
});
it("marks skipped home hours and preserves both repeated instants", () => {
  const skipped = comparisonRail(parseLocalDate("2026-03-08"), home, "Europe/London")[2];
  expect(skipped?.readings).toEqual([]);
  expect(skipped?.label).toContain("Skipped hour in home zone");
  const repeated = comparisonRail(parseLocalDate("2026-11-01"), home, "Europe/London")[1];
  expect(repeated?.readings).toEqual([
    { date: "2026-11-01", clock: "05:00 GMT" },
    { date: "2026-11-01", clock: "06:00 GMT" },
  ]);
  expect(repeated?.label).toContain("Second occurrence:");
});
