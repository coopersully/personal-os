import type { Calendar, CalendarToday } from "@personal-os/domain";
import { expect, it } from "vitest";
import { findClashes, spanWords } from "./clash";

const day = (clock: string) => `2026-12-22T${clock}:00.000Z`;
const now = new Date(day("09:00"));
const item = (id: string, from: string, to: string, extra = {}, repeating = false) => ({
  event: {
    id,
    title: id,
    calendarId: "personal",
    provider: "local",
    status: "confirmed",
    recurrence: [],
    blocks: [],
    ...extra,
  },
  startsAt: day(from),
  endsAt: day(to),
  repeating,
});
const calendars = new Map([["personal", { isWritable: true } as Calendar]]);
const deck = { id: "deck", title: "Finish deck", dueAt: day("20:00"), estimateMinutes: 120 };
const answer = (values = {}, tasks: object[] = []) =>
  ({
    happeningNow: [],
    next: null,
    later: [],
    freeTime: {
      coverage: { complete: true, reasons: [] },
      blocks: [
        { startsAt: day("08:30"), endsAt: day("10:00") },
        { startsAt: day("14:00"), endsAt: day("18:00") },
      ],
    },
    checks: { mustDos: { tasks } },
    ...values,
  }) as unknown as CalendarToday;

it("writes a span without minutes it doesn't need", () => {
  expect(spanWords(day("16:00"), day("18:00"), "UTC")).toBe("4 to 6");
  expect(spanWords(day("15:30"), day("16:15"), "UTC")).toBe("3:30 to 4:15");
});

it("offers the last free gap for a task whose time an event has", () => {
  const dinner = item("Dinner", "18:00", "20:00");
  expect(findClashes(answer({ later: [dinner] }, [deck]), now, calendars)).toEqual([
    {
      kind: "hold",
      key: `hold-deck-${deck.dueAt}`,
      task: deck,
      other: dinner.event,
      startsAt: day("16:00"),
      endsAt: day("18:00"),
    },
  ]);
});

it("offers nothing without a clash, a gap, an estimate or a sure answer", () => {
  const dinner = item("Dinner", "18:00", "20:00");
  const none = (values: object, tasks: object[]) =>
    expect(findClashes(answer(values, tasks), now, calendars)).toEqual([]);
  none({ later: [item("Lunch", "12:00", "13:00")] }, [deck]);
  none({ later: [dinner] }, [{ ...deck, estimateMinutes: 600 }]);
  none({ later: [dinner] }, [{ ...deck, estimateMinutes: null }]);
  none({ later: [dinner] }, [{ ...deck, dueAt: day("08:00") }]);
  none({ later: [dinner, item("Finish deck", "16:00", "18:00")] }, [deck]);
  const { freeTime } = answer();
  none({ later: [dinner], freeTime: { ...freeTime, coverage: { complete: false, reasons: [] } } }, [
    deck,
  ]);
});

it("moves only an event that is the person's alone into the first gap", () => {
  const review = item("Review", "11:00", "12:00", { provider: "google" });
  const gym = item("Gym", "11:30", "12:30");
  expect(findClashes(answer({ later: [review, gym] }), now, calendars)).toEqual([
    {
      kind: "move",
      key: `move-Gym-${gym.startsAt}-Review`,
      event: gym.event,
      other: review.event,
      startsAt: day("09:00"),
      endsAt: day("10:00"),
    },
  ]);
  const swapped = answer({
    next: { occurrence: { ...gym, startsAt: day("10:45") } },
    later: [review],
  });
  expect(findClashes(swapped, now, calendars)[0]).toMatchObject({ kind: "move", event: gym.event });
  const fixed = (extra: object, repeating = false) =>
    findClashes(
      answer({ later: [review, item("Gym", "11:30", "12:30", extra, repeating)] }),
      now,
      calendars,
    );
  expect(fixed({ attendees: [{ email: "maya@example.test" }] })).toEqual([]);
  expect(fixed({}, true)).toEqual([]);
  expect(fixed({ calendarId: "gone" })).toEqual([]);
});
