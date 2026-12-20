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
  expect(skipped?.label).toContain("Skipped home time");
  const repeated = comparisonRail(parseLocalDate("2026-11-01"), home, "Europe/London")[1];
  expect(repeated?.readings).toEqual([
    { date: "2026-11-01", clock: "05:00 GMT" },
    { date: "2026-11-01", clock: "06:00 GMT" },
  ]);
  expect(repeated?.label).toContain("Second occurrence:");
});

it("distinguishes the skipped and valid halves of Lord Howe's spring transition", () => {
  const row = comparisonRail(
    parseLocalDate("2026-10-04"),
    "Australia/Lord_Howe",
    "Europe/London",
  )[2];
  expect(row?.halves[0]?.readings).toEqual([]);
  expect(row?.halves[1]?.readings).toHaveLength(1);
  expect(row?.halves[1]?.label).toContain("2026-10-04 02:30 Australia/Lord_Howe.");
  expect(row?.halves[1]?.label).not.toContain("Skipped");
});
it("resolves Lord Howe's repeated half-hour without calling the whole hour repeated", () => {
  const row = comparisonRail(
    parseLocalDate("2026-04-05"),
    "Australia/Lord_Howe",
    "Europe/London",
  )[1];
  expect(row?.halves[0]?.readings).toHaveLength(1);
  expect(row?.halves[1]?.readings).toHaveLength(2);
  expect(row?.halves[0]?.label).not.toContain("Second occurrence");
  expect(row?.halves[1]?.label).toContain("Second occurrence");
});
