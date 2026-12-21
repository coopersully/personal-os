import { expect, it } from "vitest";
import { captureSuggestions, titleWithoutHint } from "./capture-review";

const lists = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Errands",
    availability: "active",
    deletedAt: null,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Old",
    availability: "archived",
    deletedAt: null,
  },
] as const;
// Tuesday, December 22, 2026 at 10:30 in New York, already Wednesday in Tokyo.
const now = new Date("2026-12-22T15:30:00Z");
const read = (
  title: string,
  dismissed: ReadonlySet<string> = new Set(),
  timeZone = "America/New_York",
) => captureSuggestions(title, { now, timeZone, lists, dismissed });

it("reads a work day and a deadline as two separate changes", () => {
  const suggestions = read("Draft the report Thursday due Friday");
  expect(suggestions.map((suggestion) => suggestion.change)).toEqual([
    { field: "workDay", value: "2026-12-24" },
    // The end of Friday in New York, so the Task is not late during that day.
    { field: "dueAt", value: "2026-12-26T04:59:00.000Z" },
  ]);
  expect(suggestions.map((suggestion) => suggestion.label)).toEqual([
    expect.stringMatching(/Thu.*Dec.*24|24.*Dec/),
    expect.stringMatching(/^Due .*(Dec.*25|25.*Dec)/),
  ]);
});

it("uses the planner's own day across time zones", () => {
  // Already Wednesday in Tokyo.
  expect(read("Call Lee tomorrow", new Set(), "Asia/Tokyo")[0]?.change).toEqual({
    field: "workDay",
    value: "2026-12-24",
  });
  expect(read("Call Lee tomorrow")[0]?.change).toEqual({ field: "workDay", value: "2026-12-23" });
});

it("offers only an active List it can name and never a repeat it cannot keep", () => {
  expect(read("Buy stamps list:errands every week for 30 min").map((s) => s.change)).toEqual([
    { field: "listId", value: lists[0].id },
    { field: "estimate", value: "30" },
  ]);
  expect(read("Buy stamps list:Old").map((s) => s.change.field)).toEqual([]);
  expect(read("Buy stamps list:Secret").map((s) => s.change.field)).toEqual([]);
  expect(read("Plan offsite for 2 hours")[0]?.label).toBe("Takes 2 hr");
});

it("keeps a dismissed reading gone while the same words remain", () => {
  const [friday] = read("Call Sam Friday");
  if (!friday) throw new Error("Expected a suggestion");
  expect(read("Call Sam Friday", new Set([friday.key]))).toEqual([]);
  expect(read("Call Sam about the lease Friday", new Set([friday.key]))).toEqual([]);
  expect(read("Call Sam Monday", new Set([friday.key]))).toHaveLength(1);
});

it("removes only the used words from the title", () => {
  const [hint] = read("Call Sam Friday, about the lease");
  if (!hint) throw new Error("Expected a suggestion");
  expect(titleWithoutHint("Call Sam Friday, about the lease", hint.hint)).toBe(
    "Call Sam, about the lease",
  );
  const [only] = read("tomorrow");
  if (!only) throw new Error("Expected a suggestion");
  expect(titleWithoutHint("tomorrow", only.hint)).toBe("tomorrow");
});
