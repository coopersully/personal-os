import type { calendarEvents } from "@personal-os/database";
import { deduplicateEvents, foldedCopies } from "./calendar-duplicates.js";

type Record = typeof calendarEvents.$inferSelect;

// Two calendars in the personal account, one in the work account.
const accounts = new Map([
  ["personal", "home"],
  ["invites", "home"],
  ["work", "office"],
]);

function event(id: string, calendarId: string, values: Partial<Record> = {}): Record {
  return {
    id,
    calendarId,
    provider: "google",
    title: id,
    notes: null,
    location: null,
    url: null,
    raw: null,
    remoteEventId: id,
    blockSourceEventId: null,
    allDay: false,
    status: "confirmed",
    transparency: "busy",
    startsAt: new Date("2026-12-10T18:00:00.000Z"),
    endsAt: new Date("2026-12-10T19:00:00.000Z"),
    ...values,
  } as Record;
}

const shown = (...records: Record[]) =>
  deduplicateEvents(records, accounts).records.map((record) => record.id);
const notionNotes = "Event blocked with Notion Calendar https://example.com";

describe("events that reach nohmi more than once", () => {
  it("shows the original instead of the copy Notion Calendar made, whichever comes first", () => {
    const copy = event("copy", "work", { title: "Busy", notes: notionNotes });
    const dinner = event("dinner", "personal", { title: "Dinner" });
    expect(shown(copy, dinner)).toEqual(["dinner"]);
    expect(shown(dinner, copy)).toEqual(["dinner"]);
    const named = event("named", "work", { title: "Dinner", notes: notionNotes });
    expect(shown(named, dinner)).toEqual(["dinner"]);
    const identity = deduplicateEvents([copy, dinner], accounts);
    expect(identity.canonicalIdBySourceId.get("copy")).toBe("dinner");
  });

  it("lists the records folded into each event, and nothing for an event without copies", () => {
    const copy = event("copy", "work", { title: "Busy", notes: notionNotes });
    const dinner = event("dinner", "personal", { title: "Dinner" });
    const lunch = event("lunch", "personal", { startsAt: new Date("2026-12-10T17:00:00.000Z") });
    const records = [lunch, copy, dinner];
    expect(foldedCopies(records, deduplicateEvents(records, accounts))).toEqual([
      { eventId: "dinner", records: [copy] },
    ]);
  });

  it("keeps a copy that has no original to speak for it", () => {
    const copy = event("copy", "work", { title: "Busy", notes: notionNotes });
    const other = { title: "Dinner" };
    expect(shown(copy)).toEqual(["copy"]);
    expect(shown(copy, event("same-calendar", "work", other))).toHaveLength(2);
    expect(
      shown(copy, event("cancelled", "personal", { ...other, status: "cancelled" })),
    ).toHaveLength(2);
    expect(shown(copy, event("free", "personal", { ...other, transparency: "free" }))).toHaveLength(
      2,
    );
    expect(
      shown(copy, event("later", "personal", { endsAt: new Date("2026-12-10T20:00:00.000Z") })),
    ).toHaveLength(2);
    // Its own name says it copies something else.
    const lunch = event("lunch-copy", "work", { title: "Lunch", notes: notionNotes });
    expect(shown(lunch, event("dinner", "personal", other))).toHaveLength(2);
  });

  it("joins one Partiful event in two calendars of one account", () => {
    expect(
      shown(
        event("a", "personal", { remoteEventId: "partifulevent1", title: "Party | Partiful" }),
        event("b", "invites", { remoteEventId: "_partifulevent1", title: "Party" }),
      ),
    ).toEqual(["a"]);
    expect(
      shown(
        event("a", "personal", { title: "Party | Partiful", notes: "https://partiful.com/e/1" }),
        event("b", "invites", { title: "Party", url: "https://partiful.com/e/1" }),
      ),
    ).toEqual(["a"]);
  });

  it("joins a Luma pair whose addresses differ, and nothing else in one account", () => {
    const luma = { title: "Founders breakfast", notes: "https://lu.ma/abc" };
    expect(
      shown(
        event("a", "personal", { ...luma, location: "12 Main St" }),
        event("b", "invites", {
          title: "Founders Breakfast",
          location: "12 Main Street, Floor 2",
          raw: { organizer: { email: "calendar-invite@lu.ma" } },
        }),
      ),
    ).toEqual(["a"]);
    // Same calendar, or no invitation service: two events.
    expect(shown(event("a", "personal", luma), event("b", "personal", luma))).toHaveLength(2);
    expect(
      shown(
        event("a", "personal", { title: "Standup" }),
        event("b", "invites", { title: "Standup", raw: { organizer: "unknown" } }),
      ),
    ).toHaveLength(2);
  });

  it("folds the copy when Google keeps Notion's line as HTML", () => {
    const notes =
      'Event blocked with <b><a href="https://www.notion.com/product/calendar">Notion Calendar</a></b>.';
    const copy = event("copy", "work", { title: "Busy", notes });
    expect(shown(copy, event("dinner", "personal", { title: "Dinner" }))).toEqual(["dinner"]);
  });

  it("joins one flight added by two apps minutes apart, with its Notion copy", () => {
    const gmail = event("gmail", "personal", { title: "Flight to Chicago (AA 1234)" });
    const flighty = event("flighty", "invites", {
      title: "✈ JFK→ORD • AA1234",
      startsAt: new Date("2026-12-10T18:12:00.000Z"),
      endsAt: new Date("2026-12-10T19:20:00.000Z"),
    });
    const copy = event("copy", "work", {
      title: "Busy",
      notes: notionNotes,
      startsAt: flighty.startsAt,
      endsAt: flighty.endsAt,
    });
    expect(shown(gmail, flighty, copy)).toEqual(["gmail"]);
    const nextDay = event("tomorrow", "invites", {
      title: "✈ JFK→ORD • AA1234",
      startsAt: new Date("2026-12-11T18:00:00.000Z"),
      endsAt: new Date("2026-12-11T19:00:00.000Z"),
    });
    expect(shown(gmail, nextDay)).toHaveLength(2);
    // A code in an ordinary title is not a flight number.
    expect(
      shown(
        event("a", "personal", { title: "Review PR 440" }),
        event("b", "work", { title: "Discuss PR 440" }),
      ),
    ).toHaveLength(2);
  });

  it("never folds nohmi's own linked blocks", () => {
    const block = event("block", "work", {
      title: "Busy",
      notes: notionNotes,
      blockSourceEventId: "dinner",
    });
    expect(shown(block, event("dinner", "personal"))).toHaveLength(2);
  });
});
