import { describe, expect, it } from "vitest";
import { detectMailEvent, mailEventTitle, mailOwnText } from "./mail-event.js";

// Thursday, December 24, 2026 at 9 AM in Chicago.
const receivedAt = new Date("2026-12-24T15:00:00.000Z");
const find = (bodyText: string, subject = "Glow pickleball", timeZone = "America/Chicago") =>
  detectMailEvent({ subject, bodyText, receivedAt, timeZone });
const start = (bodyText: string, timeZone?: string) =>
  find(bodyText, undefined, timeZone)?.startsAt;

describe("detectMailEvent", () => {
  it("reads the event a plain email is about", () => {
    expect(
      find(
        "Bring a friend!\n\nWhen: Saturday, December 27, 2026 from 7:00 PM to 10:00 PM\nWhere: Riverside Courts, 12 Oak St\n\nSee you there",
        "Reminder: Glow in the dark pickleball",
      ),
    ).toEqual({
      title: "Glow in the dark pickleball",
      startsAt: "2026-12-28T01:00:00.000Z",
      endsAt: "2026-12-28T04:00:00.000Z",
      timezone: "America/Chicago",
      location: "Riverside Courts, 12 Oak St",
    });
  });
  it.each([
    ["Sat, Dec 26 · 7:00 PM EST", "2026-12-27T00:00:00.000Z"],
    ["Join us Dec 26th, 7-10pm", "2026-12-27T01:00:00.000Z"],
    ["Brunch is Dec 27 11-1 PM", "2026-12-27T17:00:00.000Z"],
    ["We start at 7 p.m. on Saturday", "2026-12-27T01:00:00.000Z"],
    ["Dinner tomorrow at noon", "2026-12-25T18:00:00.000Z"],
    ["The call is 26 December at 19:00", "2026-12-27T01:00:00.000Z"],
    ["Class: 12/26 6:30pm", "2026-12-27T00:30:00.000Z"],
    ["Meet on 2027-01-05 at 09:00", "2027-01-05T15:00:00.000Z"],
    ["Party on Jan 3 at 8pm", "2027-01-04T02:00:00.000Z"],
    ["DATE\nSaturday, December 26\nTIME\n7:00 PM", "2026-12-27T01:00:00.000Z"],
    ["Join us Dec 26. Doors open at 7 PM", "2026-12-27T01:00:00.000Z"],
    ["Dec 31, 10 PM - 1 AM", "2027-01-01T04:00:00.000Z"],
  ])("reads %s", (body, startsAt) => {
    expect(start(body)).toBe(startsAt);
  });
  it("reads a December date in a January email as the one that just passed", () => {
    // Tuesday, January 5, 2027 at 8 PM in Chicago.
    const january = (bodyText: string) =>
      detectMailEvent({
        subject: "Glow pickleball",
        bodyText,
        receivedAt: new Date("2027-01-06T02:00:00.000Z"),
        timeZone: "America/Chicago",
      })?.startsAt;
    expect(january("Thanks for playing on Dec 28 at 7 PM")).toBeUndefined();
    expect(january("Thanks for playing on 12/28 at 7 PM")).toBeUndefined();
    expect(january("Join us Jan 9 at 7 PM")).toBe("2027-01-10T01:00:00.000Z");
    expect(january("Join us Dec 3, 2027 at 7 PM")).toBe("2027-12-04T01:00:00.000Z");
  });
  it("ends after midnight when the email does", () => {
    expect(find("Dec 31, 10 PM - 1 AM")?.endsAt).toBe("2027-01-01T07:00:00.000Z");
  });
  it("reads the end, the address under the time and the hour it is there", () => {
    expect(
      find(
        "Friday, January 15, 2027, | 5:00 p.m. - 7:30 p.m.\nRiverside Courts | (212) 555-0100\n12 Oak St., New York, N.Y.10001\nTo RSVP, email us",
      ),
    ).toMatchObject({
      startsAt: "2027-01-15T22:00:00.000Z",
      endsAt: "2027-01-16T00:30:00.000Z",
      timezone: "America/New_York",
      location: "Riverside Courts, 12 Oak St., New York, N.Y.10001",
    });
  });
  it("reads an address with no venue, in the person's zone where the state has two", () => {
    expect(find("Dec 26 at 7 PM\n\n12 Oak St, Nashville, TN 37201")).toMatchObject({
      startsAt: "2026-12-27T01:00:00.000Z",
      location: "12 Oak St, Nashville, TN 37201",
    });
  });
  it("uses a meeting link when no place is named", () => {
    expect(find("Friday 3pm https://meet.google.com/abc-defg-hij")?.location).toBe(
      "https://meet.google.com/abc-defg-hij",
    );
  });
  it.each([
    ["no time", "See you on Saturday, December 26"],
    ["no date", "Doors open at 7 PM"],
    ["a delivery", "Your package arrives Dec 26 by 8 PM"],
    ["a deadline after the date", "See you Dec 26. RSVP by 5 PM."],
    ["another sentence's time", "See you Dec 26. We answer the phone until 5 PM."],
    ["a deadline", "Please reply by Friday at 5 PM"],
    ["a sale", "Sale ends Sunday at 11:59 PM"],
    ["the past", "Order placed December 20 at 3:02 PM"],
    ["opening hours", "Our team is available from 9 AM to 6 PM ET on Friday, December 25."],
    ["several days", "Yoga Dec 26 at 7 PM. Trivia Dec 28 at 8 PM."],
    ["a repeating class", "Every Tuesday at 6 PM"],
    ["an unreal date", "February 31 at 6 PM"],
    ["an impossible hour", "Dec 26 at 15 PM"],
    [
      "quoted history",
      "Sounds good.\n\nOn Thu, Dec 24, 2026 at 8:04 AM Rosa <r@x.com> wrote:\n> Friday at 5pm?",
    ],
  ])("offers nothing for %s", (_, body) => {
    expect(find(body)).toBeNull();
  });
  it("does not guess which number is the month outside America", () => {
    expect(start("Class 1/2/2027 at 6pm", "Europe/London")).toBeUndefined();
    expect(start("Class 26/12 at 6pm", "Europe/London")).toBe("2026-12-26T18:00:00.000Z");
  });
});

describe("mail text helpers", () => {
  it("names the event from the subject", () => {
    expect(mailEventTitle("Re: Fwd: You're invited to Game night")).toBe("Game night");
    expect(mailEventTitle("Re: ")).toBe("Event");
  });
  it.each([
    "Having trouble viewing this email? Click here",
    "Can't see this email? View online.",
    "View this email in your browser",
    "View as a web page.",
  ])("leaves out the line a mailing tool adds: %s", (line) => {
    expect(mailOwnText(`${line}\nGame night is on`)).toBe("Game night is on");
  });
  it("keeps a real question about seeing something", () => {
    const text = "Can you see this file?\nHaving trouble with the door, can you help?";
    expect(mailOwnText(text)).toBe(text);
  });
  it("keeps only what this message says", () => {
    expect(mailOwnText("Yes!\n> old\n\n-----Original Message-----\nolder")).toBe("Yes!");
    expect(mailOwnText("On Thu, Dec 24, 2026 Rosa wrote:\nMeet Saturday at 5 PM")).toBe("");
  });
});

describe("dates and times that are not an event", () => {
  it.each([
    "Meet on Feb 30, 2027 at 5 PM",
    "Meet on 2027-02-30 at 17:00",
    "Dec 27 at 13 PM",
    "Dec 27, 0-3 PM",
    "Dec 27, 14-15 PM",
    "Dec 27, 0 PM",
    "Dinner on December 27, 2029 at 7 PM",
    "Dinner on December 20, 2026 at 7 PM",
  ])("ignores %s", (body) => {
    expect(start(body)).toBeUndefined();
  });
  it("reads a numeric date by where the person lives", () => {
    expect(start("Class: 27/12 at 18:30", "Europe/London")).toBe("2026-12-27T18:30:00.000Z");
    expect(start("Class: 5/1/27 at 18:30", "Europe/London")).toBeUndefined();
    expect(start("Class: 1/5/27 at 18:30")).toBe("2027-01-06T00:30:00.000Z");
  });
  it("uses the time zone written after the time, or the one of the address under it", () => {
    expect(start("Dec 27 at 6 PM CET")).toBe("2026-12-27T17:00:00.000Z");
    expect(
      find("Dec 27 at 6 PM\nThe Hall | Upstairs\n12 Main St, New York, NY 10001"),
    ).toMatchObject({ startsAt: "2026-12-27T23:00:00.000Z", timezone: "America/New_York" });
    expect(find("Dec 27 at 6 PM\n12 Main St, Austin, TX 78701")).toMatchObject({
      startsAt: "2026-12-28T00:00:00.000Z",
      timezone: "America/Chicago",
    });
  });
});
