import { describe, expect, it } from "vitest";
import { readCalendarInvite } from "./icloud.js";

const invite = (event: string[], method = "REQUEST", extra: string[] = []) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `METHOD:${method}`,
    ...extra,
    "BEGIN:VEVENT",
    "UID:1",
    "SUMMARY:Game night",
    ...event,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
const timed = ["DTSTART:20261227T010000Z", "DTEND:20261227T030000Z"];

describe("readCalendarInvite", () => {
  it("reads the event an invitation carries", () => {
    expect(readCalendarInvite(invite([...timed, "LOCATION:12 Oak St"]), "America/Chicago")).toEqual(
      {
        allDay: false,
        endsAt: "2026-12-27T03:00:00.000Z",
        location: "12 Oak St",
        startsAt: "2026-12-27T01:00:00.000Z",
        timezone: "UTC",
        title: "Game night",
      },
    );
  });
  it("keeps the right instant when Outlook names its own zone", () => {
    const zone = [
      "BEGIN:VTIMEZONE",
      "TZID:Central Standard Time",
      "BEGIN:STANDARD",
      "DTSTART:16010101T020000",
      "TZOFFSETFROM:-0600",
      "TZOFFSETTO:-0600",
      "END:STANDARD",
      "END:VTIMEZONE",
    ];
    const event = [
      "DTSTART;TZID=Central Standard Time:20261226T190000",
      "DTEND;TZID=Central Standard Time:20261226T210000",
    ];
    expect(readCalendarInvite(invite(event, "REQUEST", zone), "America/Chicago")).toMatchObject({
      startsAt: "2026-12-27T01:00:00.000Z",
      timezone: "America/Chicago",
    });
  });
  it("reads a time with no zone on the person's own clock", () => {
    const event = ["DTSTART:20261226T190000", "DTEND:20261226T210000"];
    expect(readCalendarInvite(invite(event), "America/Chicago")).toMatchObject({
      endsAt: "2026-12-27T03:00:00.000Z",
      startsAt: "2026-12-27T01:00:00.000Z",
      timezone: "America/Chicago",
    });
  });
  it("reads a time in the zone it names, even when the file does not define that zone", () => {
    const event = [
      "DTSTART;TZID=America/Los_Angeles:20261226T190000",
      "DTEND;TZID=America/Los_Angeles:20261226T210000",
    ];
    expect(readCalendarInvite(invite(event), "America/Chicago")).toMatchObject({
      endsAt: "2026-12-27T05:00:00.000Z",
      startsAt: "2026-12-27T03:00:00.000Z",
      timezone: "America/Los_Angeles",
    });
  });
  it("offers nothing for a cancellation, an answer or a broken file", () => {
    expect(readCalendarInvite(invite(timed, "CANCEL"), "UTC")).toBeNull();
    expect(readCalendarInvite(invite(timed, "REPLY"), "UTC")).toBeNull();
    expect(readCalendarInvite(invite([...timed, "STATUS:CANCELLED"]), "UTC")).toBeNull();
    expect(readCalendarInvite("nope", "UTC")).toBeNull();
  });
});
