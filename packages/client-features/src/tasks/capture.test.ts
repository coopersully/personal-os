import { interpretTaskCapture, reviewTaskCaptureHint, type TaskCapture } from "./index.js";

const friday = new Date("2026-12-18T01:00:00Z");
const monday = { now: new Date("2026-12-14T17:30:00Z"), timeZone: "America/New_York" };

function at(draft: TaskCapture, index: number) {
  const hint = draft.hints[index];
  if (!hint) throw new Error("Missing capture hint");
  return hint;
}

describe("quick capture interpretations", () => {
  it.each([
    ["America/Los_Angeles", "2026-12-18"],
    ["Asia/Tokyo", "2026-12-25"],
  ])(
    "shows the next strictly future Friday in %s and keeps the unreviewed title",
    (timeZone, date) => {
      const title = "call Lee next Friday";
      const draft = interpretTaskCapture(title, { now: friday, timeZone });
      expect(draft).toEqual({
        title,
        hints: [
          { start: 9, end: title.length, reviewed: false, proposal: { field: "workDay", date } },
        ],
      });
      const hint = at(draft, 0);
      expect(reviewTaskCaptureHint(draft, hint, null)).toEqual({ title, hints: [] });
      expect(
        reviewTaskCaptureHint(draft, hint, { field: "workDay", date: "2027-01-01" }).hints[0],
      ).toMatchObject({
        reviewed: true,
        proposal: { field: "workDay", date: "2027-01-01" },
      });
    },
  );

  it("allows a chosen day and a deadline to be edited independently", () => {
    const title = "work on it Tuesday, due Friday";
    const draft = interpretTaskCapture(title, monday);
    expect(draft.hints.map((h) => h.proposal)).toEqual([
      { field: "workDay", date: "2026-12-15" },
      { field: "deadline", date: "2026-12-18" },
    ]);
    const moved = reviewTaskCaptureHint(draft, at(draft, 0), {
      field: "workDay",
      date: "2026-12-16",
    });
    expect(moved.hints[1]).toEqual(draft.hints[1]);
    const undated = reviewTaskCaptureHint(moved, at(moved, 1), null);
    expect(undated.title).toBe(title);
    expect(undated.hints.map((h) => h.proposal)).toEqual([
      { field: "workDay", date: "2026-12-16" },
    ]);
    expect(draft.hints).toHaveLength(2);
  });

  it("rejects a different field or stale answer while allowing an explicit acceptance", () => {
    const draft = interpretTaskCapture("call Sam Friday", monday);
    const hint = at(draft, 0);
    expect(reviewTaskCaptureHint(draft, hint, { field: "deadline", date: "2026-12-18" })).toBe(
      draft,
    );
    expect(reviewTaskCaptureHint(draft, hint, { field: "duration", minutes: 10 })).toBe(draft);
    const accepted = reviewTaskCaptureHint(draft, hint, hint.proposal);
    expect(at(accepted, 0)).toEqual({ ...hint, reviewed: true });
    const reparsed = interpretTaskCapture("call Sam Monday", monday);
    expect(reviewTaskCaptureHint(reparsed, hint, hint.proposal)).toBe(reparsed);
  });

  it("leaves invalid same-field corrections unresolved", () => {
    const draft = interpretTaskCapture("Plan Tuesday due Friday 30m list:Home weekly", monday);
    for (const [index, proposal] of [
      [0, { field: "workDay", date: "2026-02-30" }],
      [1, { field: "deadline", date: "2026-13-01" }],
      [2, { field: "duration", minutes: NaN }],
      [2, { field: "duration", minutes: 4 }],
      [2, { field: "duration", minutes: 1441 }],
      [2, { field: "duration", minutes: 5.5 }],
      [3, { field: "list", name: "  " }],
      [3, { field: "list", name: "a".repeat(241) }],
      [4, { field: "recurrence", rule: "every someday" }],
    ] as const) {
      expect(reviewTaskCaptureHint(draft, at(draft, index), proposal)).toBe(draft);
    }
    expect(draft.hints.every((hint) => !hint.reviewed)).toBe(true);
    expect(
      reviewTaskCaptureHint(draft, at(draft, 4), { field: "recurrence", rule: " Every   Monday " })
        .hints[4]?.proposal,
    ).toEqual({ field: "recurrence", rule: "every monday" });
  });

  it("returns exact underline spans for lists, durations and recurrence without guessing a list ID", () => {
    const title = '📞 Check in every Friday for 30 minutes list:"Friday calls"';
    const draft = interpretTaskCapture(title, monday);
    expect(draft.hints.map((h) => [title.slice(h.start, h.end), h.proposal])).toEqual([
      ["every Friday", { field: "recurrence", rule: "every friday" }],
      ["for 30 minutes", { field: "duration", minutes: 30 }],
      ['list:"Friday calls"', { field: "list", name: "Friday calls" }],
    ]);
    const revised = reviewTaskCaptureHint(draft, at(draft, 1), { field: "duration", minutes: 15 });
    expect(reviewTaskCaptureHint(revised, at(draft, 1), null)).toBe(revised);
    expect(revised.hints.map((h) => h.reviewed)).toEqual([false, true, false]);
  });

  it.each([
    ["5m", 5],
    ["for 1 hour", 60],
    ["FOR 24 HOURS", 1440],
    ["1440 minutes", 1440],
    ["0020 min", 20],
  ] as const)("keeps the exact title and span for %s", (token, minutes) => {
    const title = `Plan ${token}.`;
    expect(interpretTaskCapture(title, monday)).toEqual({
      title,
      hints: [
        {
          start: 5,
          end: title.length - 1,
          reviewed: false,
          proposal: { field: "duration", minutes },
        },
      ],
    });
  });

  it("leaves oversized and partial durations in the title without hiding later hints", () => {
    for (const token of [
      "00005m",
      "1441 min",
      "25h",
      "4m",
      "12mins",
      "abc30m",
      `${"9".repeat(10000)}h`,
    ]) {
      const title = `  Plan for ${token}, Friday  `;
      const draft = interpretTaskCapture(title, monday);
      expect(draft.title).toBe(title);
      expect(draft.hints.map((hint) => hint.proposal)).toEqual([
        { field: "workDay", date: "2026-12-18" },
      ]);
    }
  });

  it("uses calendar days across daylight saving and year changes", () => {
    expect(
      interpretTaskCapture("today by tomorrow", {
        ...monday,
        now: new Date("2026-11-01T04:30Z"),
      }).hints.map((h) => h.proposal),
    ).toEqual([
      { field: "workDay", date: "2026-11-01" },
      { field: "deadline", date: "2026-11-02" },
    ]);
    expect(
      interpretTaskCapture("Friday", { ...monday, now: new Date("2026-12-31T17:00Z") }).hints[0]
        ?.proposal,
    ).toEqual({ field: "workDay", date: "2027-01-01" });
  });

  it("keeps bare weekdays inclusive and explicit list syntax separate from tags", () => {
    const draft = interpretTaskCapture("Monday 2h list:Home WEEKLY #tag", monday);
    expect(draft.hints.map((h) => h.proposal)).toEqual([
      { field: "workDay", date: "2026-12-14" },
      { field: "duration", minutes: 120 },
      { field: "list", name: "Home" },
      { field: "recurrence", rule: "weekly" },
    ]);
  });

  it("keeps plain titles, URLs, unsupported estimates and unavailable dates intact", () => {
    for (const title of [
      "",
      "  Pick up groceries  ",
      "https://example.com/Friday #tomorrow 3m 25h 3000m",
    ]) {
      expect(interpretTaskCapture(title, monday)).toEqual({ title, hints: [] });
    }
    expect(interpretTaskCapture("call Sam Friday", { now: friday, timeZone: "invalid" })).toEqual({
      title: "call Sam Friday",
      hints: [],
    });
  });
});
