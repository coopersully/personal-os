import { describe, expect, it } from "vitest";
import { formatCalendarDate } from "./date-format.js";

describe("formatCalendarDate", () => {
  it("keeps date-only values on their written day across year and daylight-saving boundaries", () => {
    expect(formatCalendarDate("2027-01-01")).toBe("Jan 1, 2027");
    expect(formatCalendarDate("2026-11-01")).toBe("Nov 1, 2026");
    expect(formatCalendarDate("invalid")).toBe("invalid");
  });
});
