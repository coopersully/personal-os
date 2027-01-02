import {
  habitFloor,
  habitProgressWords,
  judgeProgress,
  middle,
  type ProgressFacts,
  type ProgressHabit,
  progressOverview,
  progressValue,
  progressWeeks,
  type WorkspaceProgress,
  workspaceProgress,
} from "./progress.js";

const weeks = progressWeeks("2027-01-02");
const nine = (value: number) => Array<number>(9).fill(value);
const facts = (
  workspace: ProgressFacts["workspace"],
  series: ProgressFacts["series"],
  more: Partial<ProgressFacts> = {},
) => workspaceProgress({ workspace, periods: weeks, series, ...more });
const tasks = (recent: { finished: number[]; added: number[]; old?: number[] }, more = {}) =>
  facts(
    "tasks",
    {
      finished: [...nine(8), ...recent.finished],
      added: [...nine(8), ...recent.added],
      old_open: [...nine(4), ...(recent.old ?? [4, 4, 4])],
    },
    more,
  );

describe("progress weeks", () => {
  it("covers the last twelve finished weeks, each starting on a Monday", () => {
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toBe("2026-10-05");
    expect(weeks.at(-1)).toBe("2026-12-21");
    // A week that ends today isn't finished until tomorrow.
    expect(progressWeeks("2027-01-03", 1)).toEqual(["2026-12-21"]);
    expect(progressWeeks("2027-01-04", 1)).toEqual(["2026-12-28"]);
  });
});

describe("judging a number against the person's own usual", () => {
  it("takes the middle value and skips what isn't known", () => {
    expect(middle([3, null, 1, 9])).toBe(3);
    expect(middle([1, 2])).toBe(1.5);
    expect(middle([null])).toBeNull();
  });
  it("needs two of the last three weeks to be clearly worse", () => {
    expect(judgeProgress([...nine(8), 8, 1, 8], "more", 2).state).toBe("steady");
    expect(judgeProgress([...nine(8), 8, 1, 1], "more", 2)).toMatchObject({
      state: "behind",
      behindFor: 2,
      recent: 1,
      usual: 8,
    });
    expect(judgeProgress([...nine(8), 1, 1, 8], "more", 2)).toMatchObject({
      state: "behind",
      behindFor: 2,
    });
  });
  it("counts every week in a row that was worse, and stops at one nothing is known about", () => {
    expect(judgeProgress([8, 8, 8, 8, 8, 8, 1, 1, 1, 1, 1, 1], "more", 2).behindFor).toBe(6);
    expect(judgeProgress([8, 8, 8, 8, 8, 8, 1, null, 1, 1, 1, 1], "more", 2).behindFor).toBe(4);
  });
  it("ignores a change smaller than the step or a quarter of usual", () => {
    expect(judgeProgress([...nine(2), 1, 1, 1], "more", 2).state).toBe("steady");
    expect(judgeProgress([...nine(40), 33, 33, 33], "more", 2).state).toBe("steady");
    expect(judgeProgress([...nine(40), 30, 30, 30], "more", 2).state).toBe("behind");
  });
  it("reads less as better where it is, and never judges a number without a better way", () => {
    expect(judgeProgress([...nine(10), 2, 2, 2], "less", 2).state).toBe("better");
    expect(judgeProgress([...nine(10), 90, 90, 90], null, 0)).toMatchObject({
      state: "steady",
      behindFor: 0,
    });
  });
  it("says it can't tell until there are six weeks", () => {
    const young = [null, null, null, null, null, null, null, 8, 8, 1, 1, 1];
    expect(judgeProgress(young, "more", 2)).toMatchObject({ state: "unknown", usual: null });
    expect(judgeProgress([...nine(8), null, null, 1], "more", 2).state).toBe("unknown");
  });
});

describe("Tasks", () => {
  it("notices more coming in than going out, and offers to sort the old ones", () => {
    const view = tasks({ finished: [2, 1, 2], added: [14, 20, 16], old: [20, 28, 30] });
    expect(view).toMatchObject({
      state: "behind",
      behindFor: 3,
      title: "More is coming in than going out",
      detail: "5 finished in the last three weeks, 50 added.",
      suggestion: { kind: "sort_old_tasks", question: "Sort your 30 oldest tasks?" },
    });
  });
  it("names the number that is behind when it isn't the balance", () => {
    expect(tasks({ finished: [2, 2, 2], added: [2, 2, 2] })).toMatchObject({
      state: "behind",
      title: "You’re finishing less than usual",
      suggestion: { question: "Sort your 4 oldest tasks?" },
    });
    expect(tasks({ finished: [8, 8, 8], added: [8, 8, 8], old: [12, 12, 12] })).toMatchObject({
      title: "Old tasks are piling up",
      detail: "12 have waited over 60 days.",
    });
    expect(
      tasks({ finished: [2, 2, 2], added: [2, 2, 2], old: [1, 1, 1] }).suggestion,
    ).toMatchObject({ question: "Sort your oldest task?" });
  });
  it("says so when it is going well or as usual", () => {
    expect(tasks({ finished: [14, 15, 14], added: [5, 5, 5] }).title).toBe(
      "You’re clearing more than you add",
    );
    expect(tasks({ finished: [14, 14, 14], added: [14, 14, 14] })).toMatchObject({
      state: "better",
      title: "You’re finishing more than usual",
    });
    expect(tasks({ finished: [8, 8, 8], added: [8, 8, 8] })).toMatchObject({
      state: "steady",
      title: "Tasks are moving at your usual pace",
      suggestion: null,
    });
  });
  it("offers a measure for goals once half of them have none, unless it was put off", () => {
    const steady = { finished: [8, 8, 8], added: [8, 8, 8] };
    const goals = (withoutMeasure: number) => ({ active: 4, withoutMeasure, pastDate: 0 });
    expect(tasks(steady, { goals: goals(1) }).suggestion).toBeNull();
    expect(tasks(steady, { goals: goals(3) }).suggestion?.question).toBe(
      "Say how you’ll know 3 goals are done?",
    );
    expect(
      tasks(steady, { goals: { active: 1, withoutMeasure: 1, pastDate: 0 } }).suggestion?.question,
    ).toBe("Say how you’ll know a goal is done?");
    expect(tasks(steady, { goals: goals(3), resting: new Set(["measure_goals"]) })).toMatchObject({
      suggestion: null,
      putOff: true,
    });
    // Nothing to offer is not the same as "Not now".
    expect(tasks(steady, { resting: new Set(["measure_goals"]) })).toMatchObject({
      suggestion: null,
      putOff: false,
    });
  });
  it("doesn't say more is coming in while more goes out", () => {
    const clearing = facts("tasks", {
      finished: [...nine(14), 9, 9, 9],
      added: [...nine(8), 8, 8, 8],
      old_open: [...nine(4), 4, 4, 4],
    });
    expect(clearing.title).not.toContain("coming in");
    // Twice a little more came in, and once a lot more went out.
    const even = facts("tasks", {
      finished: [...nine(8), 8, 8, 30],
      added: [...nine(8), 14, 14, 8],
      old_open: [...nine(4), 4, 4, 4],
    });
    expect(even.title).not.toContain("coming in");
  });
  it("carries habits through as they were read", () => {
    const habit: ProgressHabit = {
      id: "00000000-0000-4000-8000-000000000001",
      kind: "habit",
      name: "Walk",
      paused: false,
      weeks: [{ done: 2, target: 3 }],
    };
    expect(tasks({ finished: [8, 8, 8], added: [8, 8, 8] }, { habits: [habit] }).habits).toEqual([
      habit,
    ]);
  });
});

describe("habits and rituals", () => {
  const habit = (name: string, done: (number | null)[], more: Partial<ProgressHabit> = {}) => ({
    id: "00000000-0000-4000-8000-000000000001",
    kind: "habit" as const,
    name,
    paused: false,
    weeks: done.map((count) => (count === null ? null : { done: count, target: 3 })),
    ...more,
  });
  it("counts half the target as a good week", () => {
    expect([1, 3, 7].map(habitFloor)).toEqual([1, 2, 4]);
  });
  it("says what is holding, leaving out what is paused or new", () => {
    const walk = habit("Walk", [0, 2, 0, 3]);
    const read = habit("Reading", [3, 0, 0, 1]);
    const rest = [habit("Gym", [0, 0, 0, 0], { paused: true }), habit("New", [null, null, null])];
    expect(habitProgressWords([walk, ...rest])).toBe("Walk is holding");
    expect(habitProgressWords([walk, walk])).toBe("All of them are holding");
    expect(habitProgressWords([walk, read])).toBe("1 is holding, Reading isn’t");
    expect(habitProgressWords([walk, walk, read])).toBe("2 are holding, Reading isn’t");
    expect(habitProgressWords([walk, read, read])).toBe("1 of 3 are holding");
    expect(habitProgressWords([read])).toBe("These have been hard to keep up");
    expect(habitProgressWords(rest)).toBe("Nothing to look back on yet");
  });
});

describe("the other workspaces", () => {
  const mail = (reply: number[], moved = [0, 0, 0]) =>
    facts("mail", {
      reply_hours: [...nine(20), ...reply],
      filed: [...nine(40), 40, 40, 40],
      moved_back: [...nine(0), ...moved],
    });
  it("Mail is about how long people wait, and mail filed wrong", () => {
    expect(mail([48, 50, 52])).toMatchObject({
      state: "behind",
      title: "Your replies are taking longer",
      detail: "About 50 hours lately. You usually take about 20 hours.",
      suggestion: { kind: "clear_replies" },
    });
    expect(mail([20, 20, 20], [4, 5, 6])).toMatchObject({
      title: "More mail is being filed wrong",
      suggestion: { kind: "fix_filing" },
    });
    expect(mail([0.5, 0.5, 0.5])).toMatchObject({
      state: "better",
      title: "You’re replying faster than usual",
      detail: "Under an hour lately. You usually take about 20 hours.",
    });
    expect(mail([20, 20, 20]).title).toBe("You’re replying at your usual pace");
    expect(
      facts("mail", {
        reply_hours: Array(12).fill(null),
        filed: nine(4).concat(4, 4, 4),
        moved_back: Array(12).fill(0),
      }),
    ).toMatchObject({ title: "Mail is steady", detail: "12 filed in the last three weeks." });
  });
  const calendar = (evenings: number[], clashes = [0, 0, 0], people = [30, 30, 30]) =>
    facts("calendar", {
      people_hours: [...nine(6), ...people],
      evenings_free: [...nine(5), ...evenings],
      clashes: [...nine(0), ...clashes],
    });
  it("Calendar minds lost evenings and clashes, never time with people", () => {
    expect(calendar([1, 1, 2])).toMatchObject({
      title: "Your evenings are filling up",
      detail: "1 free a week lately. You usually have 5.",
      suggestion: { kind: "free_evenings" },
    });
    expect(calendar([5, 5, 5], [3, 3, 3])).toMatchObject({
      title: "More of your plans clash",
      suggestion: { kind: "fix_clashes" },
    });
    expect(calendar([7, 7, 7]).title).toBe("You have more free evenings than usual");
    expect(calendar([5, 5, 5])).toMatchObject({
      state: "steady",
      detail: "About 30 hours a week with other people lately.",
    });
  });
  const months = [
    "2026-06-01",
    "2026-07-01",
    "2026-08-01",
    "2026-09-01",
    "2026-10-01",
    "2026-11-01",
    "2026-12-01",
  ];
  const finances = (kept: (number | null)[]) =>
    facts("finances", { kept, spent: kept.map(() => 300_000) }, { periods: months });
  it("Finances judges what is kept, by month", () => {
    expect(finances([80_000, 80_000, 80_000, 80_000, 10_000, 20_000, -15_000])).toMatchObject({
      period: "month",
      state: "behind",
      title: "You’re keeping less than usual",
      detail: "$150 over in December. Usually about $800 kept.",
      suggestion: { kind: "review_spending", path: "/finances/months" },
    });
    expect(finances([80_000, 80_000, 80_000, 80_000, 200_000, 200_000, 200_000]).title).toBe(
      "You’re keeping more than usual",
    );
    // A month with a gap is skipped, not read as nothing kept.
    expect(finances([80_000, 80_000, null, 80_000, 80_000, 80_000, null])).toMatchObject({
      state: "steady",
      title: "You’re keeping about what you usually do",
      detail: "$800 kept in November. Usually about $800 kept.",
    });
    // Four known months are not about five.
    expect(finances([null, null, 80_000, 80_000, null, 10_000, 10_000]).state).toBe("unknown");
    expect(finances([null, null, null, null, null, 1, 2])).toMatchObject({
      state: "unknown",
      detail: "nohmi needs about five months to know what is usual for you.",
    });
  });
  it("Notes is never behind, however little is written", () => {
    const notes = (written: number[]) =>
      facts("notes", { written: [...nine(9), ...written], returned: [...nine(2), 1, 0, 0] });
    expect(notes([0, 0, 0])).toMatchObject({ state: "steady", suggestion: null });
    expect(notes([0, 0, 1])).toMatchObject({
      title: "1 new note in three weeks",
      detail: "You came back to 1 older one.",
    });
    expect(facts("notes", { written: Array(12).fill(null) }).state).toBe("unknown");
  });
});

describe("every workspace together", () => {
  const view = (
    workspace: WorkspaceProgress["workspace"],
    state: WorkspaceProgress["state"],
    behindFor = 0,
  ) => ({ ...facts(workspace, {}), state, behindFor });
  const all = (
    workspaces: WorkspaceProgress[],
    missing: Parameters<typeof progressOverview>[0]["missing"] = [],
  ) =>
    progressOverview({
      asOf: "2027-01-02T12:00:00.000Z",
      timeZone: "America/New_York",
      workspaces,
      missing,
    });
  it("names only the one that has been behind the longest", () => {
    const overview = all([
      view("tasks", "behind", 2),
      view("mail", "steady"),
      view("calendar", "behind", 5),
      view("notes", "better"),
      view("finances", "unknown"),
    ]);
    expect(overview).toMatchObject({
      behind: "calendar",
      title: "Two are fine, Calendar could use a hand",
    });
    expect(overview.workspaces.map(({ workspace }) => workspace)).toEqual([
      "calendar",
      "tasks",
      "notes",
      "mail",
      "finances",
    ]);
    expect(all([view("tasks", "behind", 2), view("mail", "steady")]).title).toBe(
      "One is fine, Tasks could use a hand",
    );
    expect(all([view("tasks", "behind", 2)]).title).toBe("Tasks could use a hand");
  });
  it("compares months with weeks by how long they are", () => {
    const money = { ...view("finances", "behind", 2), period: "month" as const };
    expect(all([view("tasks", "behind", 5), money]).behind).toBe("finances");
  });
  it("never calls everything fine while a workspace is unknown or missing", () => {
    expect(all([view("tasks", "steady"), view("mail", "better")]).title).toBe(
      "Everything is going as usual",
    );
    expect(all([view("tasks", "steady"), view("mail", "unknown")]).title).toBe(
      "One is going as usual",
    );
    expect(
      all(
        [view("tasks", "steady"), view("notes", "steady")],
        [{ workspace: "mail", reason: "unavailable" }],
      ).title,
    ).toBe("Two are going as usual");
    expect(all([view("tasks", "unknown")])).toMatchObject({
      behind: null,
      title: "Too early to tell",
    });
  });
});

it("writes values the way a person reads them", () => {
  expect(progressValue(null, "count")).toBe("–");
  expect(progressValue(1234, "count")).toBe("1,234");
  expect(progressValue(2.46, "hours")).toBe("2.5 h");
  expect(progressValue(12.4, "hours")).toBe("12 h");
  expect(progressValue(-15_000, "cents")).toBe("−$150");
});
