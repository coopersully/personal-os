import { expect, it } from "vitest";
import { scheduleQuestion } from "./open-decisions.js";

it("asks about a proposed time, naming no day for today and a date once the weekday is unclear", () => {
  const ask = (workspace: "tasks" | "calendar", at: string) =>
    scheduleQuestion({
      workspace,
      title: "Draft talk",
      at,
      now: new Date("2026-12-22T14:00:00Z"),
      timeZone: "America/New_York",
    });
  expect(ask("tasks", "2026-12-22T16:00:00Z")).toBe("Do “Draft talk” at 11:00?");
  expect(ask("tasks", "2026-12-24T14:00:00Z")).toBe("Do “Draft talk” on Thursday at 9:00?");
  expect(ask("calendar", "2026-12-22T16:00:00Z")).toBe("Move “Draft talk” to 11:00?");
  expect(ask("calendar", "2026-12-29T14:00:00Z")).toBe("Move “Draft talk” to December 29 at 9:00?");
});
