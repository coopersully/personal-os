import { expect, it } from "vitest";
import { newEventDraft } from "./event-draft";
import { titleSuggestion, withSuggestion } from "./title-suggestion";

const zone = "America/New_York";
// Friday, November 13, 2026, 10 AM in New York.
const now = new Date("2026-11-13T15:00:00.000Z");
const draft = { startDate: "2026-11-20" };
const read = (text: string) => titleSuggestion(text, draft, now, zone);

it.each([
  [
    "Dentist Tue 2–3 pm",
    "Dentist",
    "2026-11-17",
    "14:00",
    "15:00",
    "Tue, Nov 17 · 2:00 PM – 3:00 PM",
  ],
  ["Lunch tomorrow at noon", "Lunch", "2026-11-14", "12:00", undefined, "Sat, Nov 14 · 12:00 PM"],
  ["Lunch at noon tomorrow", "Lunch", "2026-11-14", "12:00", undefined, "Sat, Nov 14 · 12:00 PM"],
  [
    "Brunch on Sunday, 11-1 pm",
    "Brunch",
    "2026-11-15",
    "11:00",
    "13:00",
    "Sun, Nov 15 · 11:00 AM – 1:00 PM",
  ],
  ["Call Sam 9:30 am", "Call Sam", "2026-11-20", "09:30", undefined, "Fri, Nov 20 · 9:30 AM"],
  [
    "Standup 14:15 to 14:45",
    "Standup",
    "2026-11-20",
    "14:15",
    "14:45",
    "Fri, Nov 20 · 2:15 PM – 2:45 PM",
  ],
  ["Movie tonight at 8pm", "Movie", "2026-11-13", "20:00", undefined, "Fri, Nov 13 · 8:00 PM"],
  ["Party Fri", "Party", "2026-11-20", undefined, undefined, "Fri, Nov 20"],
  ["Feast at midnight", "Feast", "2026-11-20", "00:00", undefined, "Fri, Nov 20 · 12:00 AM"],
])("reads %s", (text, title, startDate, startTime, endTime, label) => {
  expect(read(text)).toEqual({
    title,
    startDate,
    label,
    ...(startTime && { startTime }),
    ...(endTime && { endTime }),
  });
});

it.each([
  "Dentist",
  "Tuesday",
  "Meet in room 4",
  "Read chapter 12-14",
  "Dinner next Tuesday",
  "Class every Monday at 6 pm",
  "Call at 25:00",
  "Call at 9:75 am",
  "Call at 13 pm",
  "Shift 5 pm - 3 pm",
  "Shift 1 pm - 9:88 pm",
])("leaves %s as a title", (text) => {
  expect(read(text)).toBeNull();
});

it("keeps the event's length without an end, and takes the end when there is one", () => {
  const start = newEventDraft("2026-11-13", now, zone, 45);
  const lunch = titleSuggestion("Lunch tomorrow at noon", start, now, zone);
  const dentist = titleSuggestion("Dentist Tue 2–3 pm", start, now, zone);
  const party = titleSuggestion("Party Sat", start, now, zone);
  if (!lunch || !dentist || !party) throw new Error("Missing suggestion");
  expect(withSuggestion(start, lunch, zone)).toMatchObject({
    title: "Lunch",
    startDate: "2026-11-14",
    startTime: "12:00",
    endDate: "2026-11-14",
    endTime: "12:45",
  });
  expect(withSuggestion({ ...start, allDay: true }, dentist, zone)).toMatchObject({
    allDay: false,
    startDate: "2026-11-17",
    startTime: "14:00",
    endDate: "2026-11-17",
    endTime: "15:00",
  });
  expect(withSuggestion({ ...start, allDay: true }, party, zone)).toMatchObject({
    allDay: true,
    startDate: "2026-11-14",
  });
});
