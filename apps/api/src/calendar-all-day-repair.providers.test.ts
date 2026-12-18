import { repairCalendarAllDayRange } from "./calendar-all-day-repair.js";

describe("legacy calendar date repair by provider", () => {
  it("leaves a Google mirror without DATE values unchanged", () => {
    const row = {
      allDay: true,
      provider: "google",
      startsAt: new Date("2026-10-12T04:00:00Z"),
      endsAt: new Date("2026-10-13T04:00:00Z"),
      raw: {
        start: { dateTime: "2026-10-12T00:00:00-04:00" },
        end: { dateTime: "2026-10-13T00:00:00-04:00" },
      },
    };
    expect(repairCalendarAllDayRange(row)).toEqual({
      startsAt: row.startsAt,
      endsAt: row.endsAt,
    });
  });

  it("repairs an iCloud mirror from the DATE values in its stored iCalendar document", () => {
    const data = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//test//EN",
      "BEGIN:VEVENT",
      "UID:holiday",
      "DTSTAMP:20261001T000000Z",
      "DTSTART;VALUE=DATE:20261012",
      "DTEND;VALUE=DATE:20261013",
      "SUMMARY:Holiday",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(
      repairCalendarAllDayRange({
        allDay: true,
        provider: "icloud",
        startsAt: new Date("2026-10-11T22:00:00Z"),
        endsAt: new Date("2026-10-12T22:00:00Z"),
        raw: { data },
      }),
    ).toEqual({
      startsAt: new Date("2026-10-12T00:00:00Z"),
      endsAt: new Date("2026-10-13T00:00:00Z"),
    });
  });
});
