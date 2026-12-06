import type { CalendarEvent } from "@personal-os/domain";
import { expect, it } from "vitest";
import { clockParam, gridTitle, withPendingMove } from "./grid-logic";

const d = (year: number, month: number, day: number) => ({ year, month, day });

it("titles a week inside a month, across months and across years, and a month", () => {
  expect(gridTitle("Week", [d(2026, 11, 15), d(2026, 11, 21)], d(2026, 11, 17))).toBe(
    "November 15 – 21, 2026",
  );
  expect(gridTitle("Week", [d(2026, 11, 29), d(2026, 12, 5)], d(2026, 12, 1))).toBe(
    "November 29 – December 5, 2026",
  );
  expect(gridTitle("Week", [d(2026, 12, 27), d(2027, 1, 2)], d(2026, 12, 30))).toBe(
    "December 27, 2026 – January 2, 2027",
  );
  expect(gridTitle("Month", [], d(2027, 2, 1))).toBe("February 2027");
});

it("draws a pending move until the calendar is read again after it settles", () => {
  const event = { id: "a", startsAt: "s", endsAt: "e" } as CalendarEvent;
  const pending = { id: "a", startsAt: "S", endsAt: "E" };
  expect(withPendingMove([event], pending, 5)[0]?.startsAt).toBe("S");
  expect(withPendingMove([event], { ...pending, settledAt: 10 }, 5)[0]?.startsAt).toBe("S");
  expect(withPendingMove([event], { ...pending, settledAt: 10 }, 11)[0]?.startsAt).toBe("s");
  expect(withPendingMove([event], null, 11)).toEqual([event]);
});

it("writes the editor's start time", () => {
  expect(clockParam(0)).toBe("00:00");
  expect(clockParam(14 * 60 + 30)).toBe("14:30");
});
