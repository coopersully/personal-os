import { expect, it } from "vitest";
import { chatIsQuiet, chatLayout } from "./layout";

const now = new Date("2026-03-02T15:00:00Z");
const entry = (mine: boolean, at?: string, run?: string) => ({ mine, at, run });
const layout = (entries: ReturnType<typeof entry>[]) =>
  chatLayout(entries, "UTC", now).map(({ time, first, last }) => ({
    time: time?.replace(/\s/g, " ") ?? null,
    first,
    last,
  }));

it("names each group once and shows a time only at the start and after a pause", () => {
  expect(
    layout([
      entry(false, "2026-03-02T12:00:00Z"),
      entry(false, "2026-03-02T12:01:00Z"),
      entry(true, "2026-03-02T12:02:00Z"),
      entry(false, "2026-03-02T12:03:00Z"),
      entry(false, "2026-03-02T13:03:00Z"),
    ]),
  ).toEqual([
    { time: "12:00 PM", first: true, last: false },
    { time: null, first: false, last: true },
    { time: null, first: true, last: true },
    { time: null, first: true, last: true },
    { time: "1:03 PM", first: true, last: true },
  ]);
});

it("starts another group when another run answers, and copes without times", () => {
  expect(layout([entry(false, undefined, "One"), entry(false, "later", "Two")])).toEqual([
    { time: null, first: true, last: true },
    { time: null, first: true, last: true },
  ]);
});

it("is quiet when empty or an hour after an answer, never while a question waits", () => {
  const at = "2026-03-02T14:00:00Z";
  expect(chatIsQuiet([], +now)).toBe(true);
  expect(chatIsQuiet([entry(false, at)], +now)).toBe(true);
  expect(chatIsQuiet([entry(false, at)], +now - 1)).toBe(false);
  expect(chatIsQuiet([entry(true, at)], +now)).toBe(false);
  expect(chatIsQuiet([entry(false)], +now)).toBe(false);
});
