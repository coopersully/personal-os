import { expect, it } from "vitest";
import { draftProblem, type EventDraft, eventTimes } from "./event-draft";
import {
  applySafeTemplate,
  comparison,
  quickEntry,
  reminderOffsets,
  safeTemplate,
} from "./quick-entry";

const now = new Date("2026-03-09T12:00:00Z");
const draft: EventDraft = {
  title: "Private title",
  calendarId: "local",
  allDay: false,
  startDate: "2026-03-10",
  endDate: "2026-03-10",
  startTime: "14:00",
  endTime: "15:00",
  location: "Secret place",
  notes: "Secret notes",
  reminderMinutes: [10, 30],
};
it("requires London interpretation and keeps an editable explicit range", () => {
  expect(quickEntry("dentist Tuesday 2–3 pm in London", now, "America/New_York")).toBeNull();
  const parsed = quickEntry("dentist Tuesday 2–3 pm in London", now, "America/New_York", "both");
  expect(parsed).toMatchObject({
    title: "dentist",
    startDate: "2026-03-10",
    endDate: "2026-03-10",
    startTime: "14:00",
    endTime: "15:00",
    timeZone: "Europe/London",
    location: "London",
  });
  expect(eventTimes({ ...draft, ...parsed }, "local", "America/New_York")).toMatchObject({
    startsAt: "2026-03-10T14:00:00.000Z",
    timezone: "Europe/London",
  });
  expect(
    quickEntry("dentist Tuesday 2–3 pm in London", now, "America/New_York", "place"),
  ).toMatchObject({ timeZone: "America/New_York", location: "London" });
  expect(
    quickEntry("dentist Tuesday 2–3 pm in London", now, "America/New_York", "clock"),
  ).toMatchObject({ timeZone: "Europe/London", location: "" });
});
it("does not normalize a parsed DST gap or choose an overlap", () => {
  const skipped = quickEntry(
    "dentist Sunday 2:30–3:30 am in London",
    new Date("2026-03-02T00:00Z"),
    "America/New_York",
    "place",
  );
  expect(draftProblem({ ...draft, ...skipped }, "America/New_York")).toContain("does not exist");
  const repeated = quickEntry(
    "dentist Sunday 1:30–2:30 am in London",
    new Date("2026-10-31T00:00Z"),
    "America/New_York",
    "place",
  );
  expect(draftProblem({ ...draft, ...repeated }, "America/New_York")).toContain(
    "Choose which start time",
  );
});
it("projects only safe template fields and compares both dates across midnight", () => {
  expect(safeTemplate(draft, "Europe/London")).toEqual({
    calendarId: "local",
    durationMinutes: 60,
    reminderMinutes: [10, 30],
  });
  expect(JSON.stringify(safeTemplate(draft, "Europe/London"))).not.toMatch(/Private|Secret/);
  expect(
    comparison({ startsAt: "2026-03-10T23:30Z", endsAt: "2026-03-11T00:30Z" }, "Europe/London"),
  ).toMatch(/10 March.*11 March/);
});

it("supports optional places, named zones, explicit IANA zones and selected-date context", () => {
  expect(quickEntry("walk Tuesday 2–3 pm", now, "America/New_York")).toMatchObject({
    location: "",
    timeZone: "America/New_York",
  });
  expect(quickEntry("walk Tuesday 2–3 pm in 12 Main St", now, "America/New_York")).toMatchObject({
    location: "12 Main St",
  });
  expect(
    quickEntry(
      "walk Tuesday 2–3 pm in Asia/Tokyo",
      now,
      "America/New_York",
      undefined,
      "2026-04-13",
    ),
  ).toMatchObject({ startDate: "2026-04-14", timeZone: "Asia/Tokyo" });
  expect(quickEntry("walk Tuesday 2–3 pm in New York", now, "Europe/London")).toBeNull();
});

it("rejects inherited zone names, invalid dates, and empty reminder components safely", () => {
  expect(quickEntry("walk Tuesday 2–3 pm in constructor", now, "UTC")).toMatchObject({
    timeZone: "UTC",
    location: "constructor",
  });
  expect(quickEntry("walk Tuesday 2–3 pm", now, "UTC", undefined, "2026-02-31")).toBeNull();
  expect(quickEntry("walk Tuesday 2–3 pm", now, "UTC", undefined, "nope")).toBeNull();
  expect(reminderOffsets("10,,20")).toBeNull();
});
it("applies template duration from the selected second occurrence and refuses all-day drafts", () => {
  const current = {
    ...draft,
    timeZone: "America/New_York",
    startDate: "2026-11-01",
    endDate: "2026-11-01",
    startTime: "01:30",
    endTime: "02:30",
    startInstant: "2026-11-01T06:30:00.000Z",
  };
  const template = { calendarId: "local", durationMinutes: 30, reminderMinutes: [] };
  const applied = applySafeTemplate(current, template, "Europe/London");
  expect(applied && eventTimes(applied, "local", "Europe/London")).toMatchObject({
    startsAt: "2026-11-01T06:30:00.000Z",
    endsAt: "2026-11-01T07:00:00.000Z",
  });
  expect(applySafeTemplate({ ...current, allDay: true }, template, "UTC")).toBeNull();
});

it("keeps a future second occurrence on the same Sunday instead of skipping a week", () => {
  expect(
    quickEntry("dentist Sunday 1:30–2:30 am", new Date("2026-11-01T05:45:00Z"), "America/New_York"),
  ).toMatchObject({ startDate: "2026-11-01", startTime: "01:30" });
});
