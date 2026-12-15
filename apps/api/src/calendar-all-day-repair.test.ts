import { repairCalendarAllDayRange } from "./calendar-all-day-repair.js";

describe("legacy calendar date repair", () => {
  const record = {
    allDay: true,
    provider: "google",
    timezone: "America/New_York",
    startsAt: new Date("2026-10-12T04:00:00Z"),
    endsAt: new Date("2026-10-13T04:00:00Z"),
    raw: { start: { date: "2026-10-12" }, end: { date: "2026-10-13" } },
  };
  it("repairs from authoritative source dates without mutating the stored source", () => {
    const result = repairCalendarAllDayRange(record);
    expect(result).toEqual({
      startsAt: new Date("2026-10-12T00:00:00Z"),
      endsAt: new Date("2026-10-13T00:00:00Z"),
    });
    expect(record.startsAt.toISOString()).toBe("2026-10-12T04:00:00.000Z");
    expect(repairCalendarAllDayRange({ ...record, ...result })).toEqual(result);
  });
  it.each([
    { allDay: false },
    { provider: "local" },
    { raw: null },
    { raw: { start: { date: "2026-10-10" }, end: { date: "2026-10-11" } } },
    { raw: { start: { date: "bad" }, end: { date: "2026-10-13" } } },
  ])("never guesses without usable provider evidence: %j", (patch) => {
    const value = { ...record, ...patch };
    expect(repairCalendarAllDayRange(value)).toEqual({
      startsAt: value.startsAt,
      endsAt: value.endsAt,
    });
  });

  it("repairs a legacy iCloud row from the DATE values in its stored document", () => {
    const data = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "DTSTART;VALUE=DATE:20260716",
      "DTEND;VALUE=DATE:20260717",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const legacy = {
      allDay: true,
      provider: "icloud",
      startsAt: new Date("2026-07-15T15:00:00Z"),
      endsAt: new Date("2026-07-16T15:00:00Z"),
      raw: { data, url: "https://caldav.example/event.ics" },
    };
    expect(repairCalendarAllDayRange(legacy)).toEqual({
      startsAt: new Date("2026-07-16T00:00:00Z"),
      endsAt: new Date("2026-07-17T00:00:00Z"),
    });
    const withOverride = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:trip",
      "DTSTART;VALUE=DATE:20260716",
      "DURATION:P3D",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:trip",
      "RECURRENCE-ID;VALUE=DATE:20260716",
      "DTSTART;VALUE=DATE:20260716",
      "DTEND;VALUE=DATE:20260718",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(
      repairCalendarAllDayRange({
        ...legacy,
        endsAt: new Date("2026-07-18T15:00:00Z"),
        raw: { data: withOverride },
      }),
    ).toEqual({
      startsAt: new Date("2026-07-16T00:00:00Z"),
      endsAt: new Date("2026-07-19T00:00:00Z"),
    });
    const hostile = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART-EXT;X-NOTE="${"VALUE=DATE;".repeat(8000)}":bad\r\nDTSTART;VALUE=DATE:20260716\r\nDTEND;VALUE=DATE:20260717\r\nEND:VEVENT\r\nEND:VCALENDAR`;
    const started = performance.now();
    repairCalendarAllDayRange({ ...legacy, raw: { data: hostile } });
    expect(performance.now() - started).toBeLessThan(100);
    expect(
      repairCalendarAllDayRange({ ...legacy, raw: { data: "DTSTART:20260716T090000Z" } }),
    ).toEqual({ startsAt: legacy.startsAt, endsAt: legacy.endsAt });
  });
});
