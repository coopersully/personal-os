import { describe, expect, it } from "vitest";
import {
  addDays,
  dateIn,
  daysBetween,
  daysInRange,
  finalDayOfMonth,
  formatDateWithOrdinal,
  isLocalDate,
  localDateToIso,
  parseLocalDate,
  sameLocalDate,
  startOfLocalWeek,
} from "./time.js";

describe("formatDateWithOrdinal", () => {
  it.each([
    ["2026-06-01", "June 1st"],
    ["2026-06-02", "June 2nd"],
    ["2026-06-03", "June 3rd"],
    ["2026-06-04", "June 4th"],
    ["2026-06-11", "June 11th"],
    ["2026-06-12", "June 12th"],
    ["2026-06-13", "June 13th"],
    ["2026-06-21", "June 21st"],
    ["2026-06-22", "June 22nd"],
    ["2026-06-23", "June 23rd"],
  ])("formats %s as %s", (value, expected) => {
    expect(formatDateWithOrdinal(value)).toBe(expected);
  });
});

describe("local calendar date helpers", () => {
  it("accepts only real ISO calendar days without shifting early years", () => {
    expect(isLocalDate("0099-01-01")).toBe(true);
    expect(isLocalDate("2028-02-29")).toBe(true);
    for (const value of ["2027-02-29", "2026-13-01", "2026-03-00", "2026-3-1", " 2026-03-01"])
      expect(isLocalDate(value)).toBe(false);
  });

  it("preserves calendar date keys without applying a viewer timezone", () => {
    const date = { day: 6, month: 7, year: 2026 };
    expect(localDateToIso(date)).toBe("2026-07-06");
    expect(parseLocalDate("2026-07-06")).toEqual(date);
  });

  it("compares and starts local weeks using calendar semantics", () => {
    expect(sameLocalDate({ day: 6, month: 7, year: 2026 }, { day: 6, month: 7, year: 2026 })).toBe(
      true,
    );
    expect(startOfLocalWeek({ day: 8, month: 7, year: 2026 })).toEqual({
      day: 5,
      month: 7,
      year: 2026,
    });
  });
});

it.each([
  ["2024-02", "2024-02-29"],
  ["2025-02", "2025-02-28"],
  ["2026-12", "2026-12-31"],
])("ends %s on %s", (month, expected) => {
  expect(finalDayOfMonth(month)).toBe(expected);
});

describe("ISO calendar date math", () => {
  it("moves across months, leap days and daylight saving changes", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
  });

  it("counts days between dates, and separately with both ends included", () => {
    expect(daysBetween("2026-02-27", "2026-03-01")).toBe(2);
    expect(daysBetween("2026-03-01", "2026-02-27")).toBe(-2);
    expect(daysInRange("2026-02-27", "2026-03-01")).toBe(3);
    expect(daysInRange("2026-02-27", "2026-02-27")).toBe(1);
  });

  it("reads the date where the person is, not in UTC", () => {
    const lateEvening = new Date("2026-11-04T03:30:00Z");
    expect(dateIn("America/New_York", lateEvening)).toBe("2026-11-03");
    expect(dateIn("Asia/Tokyo", lateEvening)).toBe("2026-11-04");
  });
});
