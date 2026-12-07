// @vitest-environment jsdom
import {
  dateTimeLocalToIso,
  formatEventRange,
  formatMinutes,
  formatTimelineTimeRange,
  initials,
  minuteToTime,
  normalizeShellPathname,
  nullable,
  toDateTimeLocal,
  workspaceOwnerName,
} from "./app.js";
import { loadAllTaskContainerPages } from "./features/tasks/page.js";

describe("Shared web shell helpers", () => {
  it("guards repeated Task container cursors instead of looping forever", async () => {
    const loadPage = vi.fn(async () => ({ items: ["container"], nextCursor: "repeat" }));

    await expect(loadAllTaskContainerPages(loadPage)).rejects.toThrow("repeated cursor");
    expect(loadPage).toHaveBeenCalledTimes(2);
  });

  it("keeps shell identity and local date-time helpers deterministic at their boundaries", () => {
    expect(initials("Alex Morgan Cooper")).toBe("AM");
    expect(initials("  alex  ")).toBe("A");
    expect(
      workspaceOwnerName({ displayName: " Alex Morgan ", email: "alex@example.com" } as never),
    ).toBe("Alex");
    expect(workspaceOwnerName({ displayName: " ", email: "cooper@example.com" } as never)).toBe(
      "cooper",
    );
    expect(workspaceOwnerName({ displayName: " ", email: "@example.com" } as never)).toBe("Your");
    expect(nullable("  value  ")).toBe("value");
    expect(nullable("   ")).toBeNull();
    expect(nullable(null)).toBeNull();
    expect(normalizeShellPathname("/today/")).toBe("/today");
    expect(normalizeShellPathname("")).toBe("/");
    expect(toDateTimeLocal(null, "UTC")).toBe("");
    expect(toDateTimeLocal("2026-09-07T13:05:00.000Z", "UTC")).toBe("2026-09-07T13:05");
    expect(toDateTimeLocal(undefined, "UTC", 0)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(dateTimeLocalToIso("2026-09-07T13:05", "UTC")).toBe("2026-09-07T13:05:00.000Z");
    expect(minuteToTime(0)).toBe("00:00");
    expect(minuteToTime(13 * 60 + 5)).toBe("13:05");
  });

  it("formats every timeline duration and event-range shape", () => {
    expect(formatMinutes(0)).toBe("No time");
    expect(formatMinutes(15)).toBe("15 min");
    expect(formatMinutes(60)).toBe("1 hr");
    expect(formatMinutes(75)).toBe("1 hr 15 min");
    const event = (startsAt: string, endsAt: string, allDay = false) =>
      ({ allDay, startsAt, endsAt }) as never;
    expect(
      formatEventRange(event("2026-09-07T10:00:00Z", "2026-09-07T11:00:00Z"), "UTC"),
    ).toContain("10:00 AM–11:00 AM");
    expect(
      formatEventRange(event("2026-09-07T10:00:00Z", "2026-09-08T11:00:00Z"), "UTC"),
    ).toContain("Sep 8");
    expect(
      formatEventRange(event("2026-12-31T10:00:00Z", "2027-01-01T11:00:00Z"), "UTC"),
    ).toContain("2027");
    expect(
      formatEventRange(event("2026-09-07T00:00:00Z", "2026-09-08T00:00:00Z", true), "UTC"),
    ).toContain("All day");
    expect(
      formatEventRange(event("2026-09-07T00:00:00Z", "2026-09-10T00:00:00Z", true), "UTC"),
    ).toContain("–");
    expect(
      formatTimelineTimeRange(event("2026-09-07T10:00:00Z", "2026-09-07T11:00:00Z"), "UTC"),
    ).toBe("10:00 AM–11:00 AM");
    expect(
      formatTimelineTimeRange(event("2026-09-07T10:00:00Z", "2026-09-07T10:00:30Z"), "UTC"),
    ).toContain("UTC");
  });
});
