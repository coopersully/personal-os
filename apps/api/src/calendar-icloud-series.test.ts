import { icloudSeriesOccurrences } from "./calendar-icloud-series.js";

const zone = "America/New_York";
const range = {
  from: Date.parse("2026-12-07T05:00:00.000Z"),
  to: Date.parse("2026-12-14T05:00:00.000Z"),
};

function document(...events: string[][]) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    ...events.flatMap((lines) => ["BEGIN:VEVENT", "UID:series", ...lines, "END:VEVENT"]),
    "END:VCALENDAR",
  ].join("\r\n");
}

const daily = [
  "SUMMARY:Morning walk",
  "DTSTART;TZID=America/New_York:20261201T090000",
  "DTEND;TZID=America/New_York:20261201T093000",
  "RRULE:FREQ=DAILY",
];
const starts = (data: string) =>
  icloudSeriesOccurrences(data, range, zone)?.map((occurrence) => occurrence.startsAt);

describe("iCloud repeating events", () => {
  it("leaves out deleted days, however the deletion was written", () => {
    expect(
      starts(
        document([
          ...daily,
          "EXDATE;TZID=America/New_York:20261207T090000",
          "EXDATE:20261208T140000Z",
          "EXDATE;VALUE=DATE:20261209",
        ]),
      ),
    ).toEqual([
      "2026-12-10T14:00:00.000Z",
      "2026-12-11T14:00:00.000Z",
      "2026-12-12T14:00:00.000Z",
      "2026-12-13T14:00:00.000Z",
    ]);
  });

  it("moves an occurrence into the range from after it, with its own details", () => {
    const found = icloudSeriesOccurrences(
      document(
        [...daily.slice(0, 3), "RRULE:FREQ=MONTHLY"],
        [
          "SUMMARY:Walk with Sam",
          "LOCATION:Riverside",
          "DESCRIPTION:Bring coffee",
          "STATUS:TENTATIVE",
          "TRANSP:TRANSPARENT",
          "RECURRENCE-ID;TZID=America/New_York:20270101T090000",
          "DTSTART;TZID=America/New_York:20261210T100000",
          "DTEND;TZID=America/New_York:20261210T110000",
          "ATTENDEE;PARTSTAT=DECLINED:mailto:Sam@Example.com",
        ],
      ),
      range,
      zone,
    );
    expect(found).toEqual([
      {
        allDay: false,
        startsAt: "2026-12-10T15:00:00.000Z",
        endsAt: "2026-12-10T16:00:00.000Z",
        title: "Walk with Sam",
        location: "Riverside",
        notes: "Bring coffee",
        status: "tentative",
        transparency: "free",
        declinedBy: ["sam@example.com"],
      },
    ]);
  });

  it("reads a series that began decades ago, floating times and all-day dates", () => {
    const old = ["DTSTART:20050101T090000", "DTEND:20050101T093000", "RRULE:FREQ=DAILY"];
    expect(starts(document(old))).toHaveLength(7);
    expect(starts(document(old))?.[0]).toBe("2026-12-07T14:00:00.000Z");
    const birthday = [
      "DTSTART;VALUE=DATE:20001210",
      "DTEND;VALUE=DATE:20001211",
      "RRULE:FREQ=YEARLY",
    ];
    expect(icloudSeriesOccurrences(document(birthday), range, zone)).toMatchObject([
      { allDay: true, startsAt: "2026-12-10T00:00:00.000Z", endsAt: "2026-12-11T00:00:00.000Z" },
    ]);
  });

  it("reads a zone only the document defines", () => {
    const data = document([
      "DTSTART;TZID=Office:20261201T090000",
      "DTEND;TZID=Office:20261201T100000",
      "RRULE:FREQ=WEEKLY",
    ]).replace(
      "BEGIN:VEVENT",
      [
        "BEGIN:VTIMEZONE",
        "TZID:Office",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:-0600",
        "TZOFFSETTO:-0600",
        "END:STANDARD",
        "END:VTIMEZONE",
        "BEGIN:VEVENT",
      ].join("\r\n"),
    );
    expect(starts(data)).toEqual(["2026-12-08T15:00:00.000Z"]);
  });

  it("reads a single event and a lone invited occurrence", () => {
    const single = ["DTSTART:20261208T150000Z", "DTEND:20261208T160000Z"];
    expect(starts(document(single))).toEqual(["2026-12-08T15:00:00.000Z"]);
    expect(starts(document([...single, "RECURRENCE-ID:20261208T140000Z"]))).toEqual([
      "2026-12-08T15:00:00.000Z",
    ]);
    expect(starts(document([...single, "RRULE:FREQ=DAILY;COUNT=1"]))).toHaveLength(1);
  });

  it("says when a document cannot be read in full", () => {
    const read = (data: unknown) => icloudSeriesOccurrences(data, range, zone);
    expect(read(null)).toBeNull();
    expect(read("not a calendar")).toBeNull();
    expect(read(document())).toBeNull();
    expect(read(document(daily, daily))).toBeNull();
    expect(
      read(
        document(daily, [
          "RECURRENCE-ID;RANGE=THISANDFUTURE:20261208T140000Z",
          "DTSTART:20261208T150000Z",
          "DTEND:20261208T153000Z",
        ]),
      ),
    ).toBeNull();
  });
});
