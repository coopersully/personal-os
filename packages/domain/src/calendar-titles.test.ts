import { describe, expect, it } from "vitest";
import { calendarMealsNamed, isNotionCalendarCopy, marksWorkHours } from "./calendar-titles.js";

describe("event names", () => {
  it.each([
    ["Lunch", ["lunch"]],
    ["LUNCH w/ Sam", ["lunch"]],
    ["Team luncheon", ["lunch"]],
    ["Christmas Eve Brunch (Founders)", ["breakfast", "lunch"]],
    ["Christmas Chinese Dinner", ["dinner"]],
    ["Breakfast then lunch", ["breakfast", "lunch"]],
    ["Product launch", []],
    ["Check-in", []],
  ])("reads the meals in %s", (title, meals) => {
    expect(calendarMealsNamed(title)).toEqual(meals);
  });

  it.each(["Work", " work ", "Working hours", "Workday", "Work from home", "WFH", "In the office"])(
    "takes %s as work hours",
    (title) => expect(marksWorkHours(title)).toBe(true),
  );
  it.each(["Work on the deck", "Workout", "Homework", "Work lunch", "Office Christmas party", ""])(
    "takes %s as an event of its own",
    (title) => expect(marksWorkHours(title)).toBe(false),
  );

  it("knows a copy Notion Calendar made, as plain text or as Google's HTML", () => {
    expect(isNotionCalendarCopy("Event blocked with Notion Calendar https://example.com")).toBe(
      true,
    );
    expect(
      isNotionCalendarCopy(
        'Event blocked with <b><a href="https://www.notion.com/product/calendar">Notion Calendar</a></b>.',
      ),
    ).toBe(true);
    expect(isNotionCalendarCopy("Ask about Notion Calendar")).toBe(false);
    expect(isNotionCalendarCopy(`Event blocked with ${"<".repeat(50_000)}`)).toBe(false);
    expect(isNotionCalendarCopy(null)).toBe(false);
  });
});
