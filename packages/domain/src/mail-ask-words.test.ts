import { expect, it } from "vitest";
import { mailAskWords } from "./mail-managed.js";

const now = new Date("2027-01-10T12:00:00Z");
const zone = "America/New_York";
const ask = (
  offer: Parameters<typeof mailAskWords>[0]["offer"],
  deadlineAt: string | null = null,
) => mailAskWords({ title: "Fill out the form", offer, deadlineAt }, now, zone);

it("asks what a yes makes, on the person's own clock", () => {
  expect(ask({ kind: "reminder", title: "Fill it out", at: "2027-01-27T23:00:00Z" })).toEqual({
    question: "Set a reminder for Wednesday, January 27 at 6:00 PM?",
    detail: "Fill it out",
  });
  expect(ask({ kind: "task", title: "Fill it out", dueAt: "2027-01-27T23:00:00Z" })).toEqual({
    question: "Add “Fill it out” to your tasks?",
    detail: "Due Jan 27, 6:00 PM",
  });
  const event = { title: "Visit", location: null, allDay: false, timezone: zone };
  const [startsAt, endsAt] = ["2027-01-27T00:00:00Z", "2027-01-28T00:00:00Z"];
  expect(ask({ kind: "event", event: { ...event, startsAt, endsAt } }).detail).toBe(
    "Tuesday, January 26 at 7:00 PM",
  );
  expect(ask({ kind: "event", event: { ...event, allDay: true, startsAt, endsAt } })).toEqual({
    question: "Add “Visit” to your calendar?",
    detail: "Wednesday, January 27",
  });
});

it("asks the decision itself once a reminder's time has passed", () => {
  expect(ask({ kind: "reminder", title: "Fill it out", at: "2027-01-09T23:00:00Z" })).toEqual({
    question: "Fill out the form",
    detail: "Read the email",
  });
  expect(ask(null, "2027-01-27T23:00:00Z").detail).toBe("Due Jan 27, 6:00 PM");
});
