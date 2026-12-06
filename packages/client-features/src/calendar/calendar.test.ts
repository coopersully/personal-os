import { ApiClientError } from "@personal-os/api-client";
import type { CalendarEvent } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { calendarDestinationHref, parseCalendarDestination } from "../navigation/index.js";
import {
  type CalendarOccurrenceClient,
  calendarDraftDisposition,
  calendarEventRevision,
  calendarOccurrenceDate,
  calendarOccurrenceReturn,
  calendarOccurrenceTarget,
  calendarOccurrenceUpdate,
  calendarOccurrenceUpdateNotice,
  classifyCalendarWriteError,
  isSameOccurrenceRevision,
  updateCalendarOccurrence,
} from "./index.js";

const id = "11111111-1111-4111-8111-111111111111";
const blockId = "22222222-2222-4222-8222-222222222222";

function event(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id,
    calendarId: "33333333-3333-4333-8333-333333333333",
    provider: "google",
    title: "Planning",
    notes: null,
    location: "Studio",
    conferenceUrl: null,
    url: null,
    startsAt: "2026-12-07T15:00:00.000Z",
    endsAt: "2026-12-07T16:00:00.000Z",
    timezone: "America/New_York",
    allDay: false,
    blockSourceEventId: null,
    blockMode: null,
    blocks: [
      {
        calendarId: "44444444-4444-4444-8444-444444444444",
        eventId: blockId,
        mode: "busy",
        provider: "local",
        updatedAt: "2026-12-01T00:00:01.000Z",
      },
    ],
    remoteEventId: "remote",
    status: "confirmed",
    recurrence: [],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  } as CalendarEvent;
}

const apiError = (status: number, details?: unknown) =>
  new ApiClientError({ code: "x", message: "Refused by the provider.", status, details });

describe("occurrence targeting", () => {
  it("keeps the revision of the event and every busy block it was opened from", () => {
    const target = calendarOccurrenceTarget(event());
    expect(target).toMatchObject({
      eventId: id,
      scope: "single",
      revision: {
        expectedUpdatedAt: "2026-12-01T00:00:00.000Z",
        expectedBlockUpdatedAtById: { [blockId]: "2026-12-01T00:00:01.000Z" },
      },
    });
    expect(calendarOccurrenceTarget(event({ recurrence: ["RRULE:FREQ=WEEKLY"] })).scope).toBe(
      "series",
    );
    expect(isSameOccurrenceRevision(target, event())).toBe(true);
    expect(isSameOccurrenceRevision(target, event({ updatedAt: "2026-12-02T00:00:00.000Z" }))).toBe(
      false,
    );
    expect(isSameOccurrenceRevision(target, event({ blocks: [] }))).toBe(false);
    expect(
      calendarEventRevision({ updatedAt: "2026-12-01T00:00:00.000Z" } as CalendarEvent),
    ).toEqual({ expectedUpdatedAt: "2026-12-01T00:00:00.000Z", expectedBlockUpdatedAtById: {} });
  });

  it("sends only what changed, with the revision, and moves timing together", () => {
    const before = event();
    const target = calendarOccurrenceTarget(before);
    expect(
      calendarOccurrenceUpdate(target, before, {
        title: " Planning ",
        location: "Studio ",
        notes: "",
        timing: {
          startsAt: before.startsAt,
          endsAt: before.endsAt,
          allDay: false,
          timezone: "UTC",
        },
      }),
    ).toEqual({ title: "Planning", ...target.revision });
    expect(
      calendarOccurrenceUpdate(target, before, {
        title: "Planning",
        location: null,
        notes: "Bring notes",
        timing: {
          startsAt: "2026-12-08T15:00:00.000Z",
          endsAt: "2026-12-08T16:00:00.000Z",
          allDay: false,
          timezone: "America/New_York",
        },
      }),
    ).toEqual({
      title: "Planning",
      location: null,
      notes: "Bring notes",
      startsAt: "2026-12-08T15:00:00.000Z",
      endsAt: "2026-12-08T16:00:00.000Z",
      allDay: false,
      timezone: "America/New_York",
      ...target.revision,
    });
  });

  it("returns to the date the occurrence now starts on, with it selected", () => {
    const moved = event({
      startsAt: "2026-12-09T03:30:00.000Z",
      endsAt: "2026-12-09T04:30:00.000Z",
    });
    // 03:30 UTC is still the evening of the 8th in New York.
    expect(calendarOccurrenceDate(moved, "America/New_York")).toBe("2026-12-08");
    const destination = calendarOccurrenceReturn(moved, "America/New_York", {
      view: "week",
      weekends: false,
    });
    expect(destination).toEqual({
      family: "calendar",
      view: "week",
      date: "2026-12-08",
      event: id,
      weekends: false,
    });
    const href = calendarDestinationHref(destination);
    expect(href).toBe(`/calendar?view=week&date=2026-12-08&event=${id}&weekends=0`);
    const url = new URL(href, "https://nohmi.invalid");
    expect(parseCalendarDestination(url.pathname, url.searchParams)).toEqual({
      status: "valid",
      destination,
    });
    // A provider all-day date is a calendar date, not an instant in the account timezone.
    expect(
      calendarOccurrenceDate(
        event({ allDay: true, startsAt: "2026-12-10T00:00:00.000Z" }),
        "America/Los_Angeles",
      ),
    ).toBe("2026-12-10");
  });
});

describe("write classification", () => {
  it.each([
    [apiError(422), "rejected"],
    [apiError(403), "rejected"],
    [apiError(409), "conflict"],
    [apiError(404), "gone"],
    [apiError(503), "uncertain"],
    [new TypeError("Failed to fetch"), "uncertain"],
    [apiError(409, { completedEffects: [{ action: "delete" }] }), "uncertain"],
    [apiError(503, { partialEffect: "provider_event_updated" }), "landed"],
    [apiError(503, { completedEffects: [{ action: "update" }] }), "landed"],
    [
      apiError(503, {
        partialEffect: "provider_event_updated",
        completedEffects: [{ action: "update" }],
        indeterminateEffects: [],
        pendingEffects: [],
      }),
      "landed",
    ],
    // The source event updated but the busy block was refused: no sync will finish it.
    [
      apiError(403, {
        partialEffect: "provider_event_updated",
        completedEffects: [{ action: "update", role: "source" }],
        indeterminateEffects: [],
        pendingEffects: [{ action: "update", role: "block" }],
      }),
      "partial",
    ],
    [
      apiError(503, { completedEffects: [{ action: "update" }], indeterminateEffects: [{}] }),
      "uncertain",
    ],
  ] as const)("classifies %o as %s", (error, failure) => {
    expect(classifyCalendarWriteError(error)).toBe(failure);
  });

  it("treats a schema refusal as definitive", () => {
    const error = new Error("bad");
    error.name = "ZodError";
    expect(classifyCalendarWriteError(error)).toBe("rejected");
  });
});

describe("two sessions edit the same occurrence", () => {
  function server() {
    let record = event();
    const client: CalendarOccurrenceClient = {
      updateEvent: vi.fn(async (_id, input) => {
        if (input.expectedUpdatedAt !== record.updatedAt) throw apiError(409);
        record = {
          ...record,
          ...(input as Partial<CalendarEvent>),
          updatedAt: new Date(Date.parse(record.updatedAt) + 1_000).toISOString(),
        };
        return record;
      }),
      getEvent: vi.fn(async () => record),
    };
    return { client, read: () => record };
  }

  it("refuses the stale save, rereads the current version and keeps the draft locked", async () => {
    const { client, read } = server();
    const opened = event();
    const phone = calendarOccurrenceTarget(opened);
    const desk = calendarOccurrenceTarget(opened);

    const first = await updateCalendarOccurrence(
      client,
      desk,
      calendarOccurrenceUpdate(desk, opened, {
        title: "Desk title",
        location: "Studio",
        notes: null,
      }),
    );
    expect(first.kind).toBe("saved");

    const stale = await updateCalendarOccurrence(
      client,
      phone,
      calendarOccurrenceUpdate(phone, opened, {
        title: "Phone title",
        location: "Cafe",
        notes: null,
      }),
    );
    expect(stale).toEqual({ kind: "conflict", current: read() });
    expect(read().title).toBe("Desk title");
    expect(calendarDraftDisposition(stale)).toBe("locked");
    const notice = calendarOccurrenceUpdateNotice(stale, {
      sentence: true,
      rejection: () => ({ title: "x" }),
    });
    expect(notice).toMatchObject({
      tone: "error",
      title: "This event changed elsewhere.",
      action: { kind: "reload", label: "Reload event" },
      persistent: true,
    });
    expect(notice.description).toContain("Your changes are still in the form");

    // Reloading starts again from the current revision, which then saves.
    const reloaded = calendarOccurrenceTarget(read());
    const saved = await updateCalendarOccurrence(
      client,
      reloaded,
      calendarOccurrenceUpdate(reloaded, read(), {
        title: "Phone title",
        location: "Cafe",
        notes: null,
      }),
    );
    expect(saved.kind).toBe("saved");
    expect(read()).toMatchObject({ title: "Phone title", location: "Cafe" });
  });

  it("keeps a Reload path for a conflict whose current version could not be read", async () => {
    const client: CalendarOccurrenceClient = {
      updateEvent: vi.fn().mockRejectedValue(apiError(409)),
      getEvent: vi.fn().mockRejectedValue(new TypeError("offline")),
    };
    const outcome = await updateCalendarOccurrence(client, calendarOccurrenceTarget(event()), {
      title: "x",
    });
    expect(outcome).toEqual({ kind: "conflict", current: null });
    expect(calendarDraftDisposition(outcome)).toBe("locked");
    const shown = calendarOccurrenceUpdateNotice(outcome, { rejection: () => ({ title: "x" }) });
    expect(shown.action).toEqual({ kind: "reload", label: "Reload event" });
    expect(shown.description).toContain("reload to try again");
  });

  it("reports an event deleted in the other session as gone", async () => {
    const client: CalendarOccurrenceClient = {
      updateEvent: vi.fn().mockRejectedValue(apiError(409)),
      getEvent: vi.fn().mockRejectedValue(apiError(404)),
    };
    const outcome = await updateCalendarOccurrence(client, calendarOccurrenceTarget(event()), {
      title: "x",
    });
    expect(outcome).toEqual({ kind: "gone" });
    expect(calendarDraftDisposition(outcome)).toBe("locked");
    const missing = await updateCalendarOccurrence(
      { updateEvent: vi.fn().mockRejectedValue(apiError(404)), getEvent: vi.fn() },
      calendarOccurrenceTarget(event()),
      { title: "x" },
    );
    expect(missing).toEqual({ kind: "gone" });
  });
});

describe("provider results", () => {
  const target = calendarOccurrenceTarget(event());
  const notice = (error: unknown) =>
    updateCalendarOccurrence(
      { updateEvent: vi.fn().mockRejectedValue(error), getEvent: vi.fn() },
      target,
      { title: "x" },
    );

  it("keeps a provider refusal editable with the host's own wording", async () => {
    const outcome = await notice(apiError(422));
    expect(outcome.kind).toBe("rejected");
    expect(calendarDraftDisposition(outcome)).toBe("editable");
    expect(
      calendarOccurrenceUpdateNotice(outcome, {
        rejection: (error) => ({ title: (error as Error).message }),
      }),
    ).toEqual({ tone: "error", title: "Refused by the provider.", persistent: true });
  });

  it("says honestly when the provider has the change but nohmi has not recorded it", async () => {
    const outcome = await notice(apiError(503, { partialEffect: "provider_event_updated" }));
    expect(outcome.kind).toBe("landed");
    expect(calendarDraftDisposition(outcome)).toBe("locked");
    expect(
      calendarOccurrenceUpdateNotice(outcome, { rejection: () => ({ title: "" }) }),
    ).toMatchObject({ title: "Waiting for your calendar to confirm", persistent: true });
  });

  it("reports a multi-calendar update that stopped part way as partial, with Reload", async () => {
    const outcome = await notice(
      apiError(403, {
        partialEffect: "provider_event_updated",
        completedEffects: [{ action: "update", role: "source" }],
        pendingEffects: [{ action: "update", role: "block" }],
      }),
    );
    expect(outcome.kind).toBe("partial");
    expect(calendarDraftDisposition(outcome)).toBe("locked");
    const shown = calendarOccurrenceUpdateNotice(outcome, { rejection: () => ({ title: "" }) });
    expect(shown).toMatchObject({
      title: "Only part of this change reached your calendars",
      action: { kind: "reload", label: "Reload event" },
    });
    expect(shown.description).toContain("A sync won’t finish the rest");
  });

  it("never claims success for an unconfirmed save", async () => {
    const outcome = await notice(new TypeError("Failed to fetch"));
    expect(outcome.kind).toBe("uncertain");
    // A provider write whose local commit failed passes the revision check again, so the same
    // draft is never sent again before a reload.
    expect(calendarDraftDisposition(outcome)).toBe("locked");
    const shown = calendarOccurrenceUpdateNotice(outcome, { rejection: () => ({ title: "" }) });
    expect(shown).toMatchObject({
      tone: "error",
      title: "Couldn’t confirm the event was saved",
      action: { kind: "reload", label: "Reload event" },
    });
    expect(shown.description).toContain("could repeat the change at your provider");
    expect(shown.description).not.toMatch(/safe/i);
  });

  it("confirms a save only from the API's record", async () => {
    const saved = event({ title: "Saved" });
    const outcome = await updateCalendarOccurrence(
      { updateEvent: vi.fn().mockResolvedValue(saved), getEvent: vi.fn() },
      target,
      { title: "Saved" },
    );
    expect(outcome).toEqual({ kind: "saved", event: saved });
    expect(calendarDraftDisposition(outcome)).toBe("close");
    expect(
      calendarOccurrenceUpdateNotice(outcome, { sentence: true, rejection: () => ({ title: "" }) }),
    ).toEqual({ tone: "success", title: "Event saved.", persistent: false });
    expect(
      calendarOccurrenceUpdateNotice({ kind: "gone" }, { rejection: () => ({ title: "" }) }).title,
    ).toBe("This event is no longer available");
  });
});
