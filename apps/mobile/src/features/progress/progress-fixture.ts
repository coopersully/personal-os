import {
  type ProgressHabit,
  type ProgressOverview,
  progressOverview,
  progressWeeks,
  progressWorkspaces,
  type WorkspaceProgress,
  workspaceProgress,
} from "@personal-os/domain";

/** Sample numbers for tests and previews. Nobody's own. */
const weeks = progressWeeks("2027-01-02");
const months = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"];
const habit = (
  id: string,
  kind: ProgressHabit["kind"],
  name: string,
  target: number,
  done: (number | null)[],
): ProgressHabit => ({
  id,
  kind,
  name,
  paused: false,
  weeks: done.map((count) => (count === null ? null : { done: count, target })),
});

export const progressFixture: Record<WorkspaceProgress["workspace"], WorkspaceProgress> = {
  tasks: workspaceProgress({
    workspace: "tasks",
    periods: weeks,
    series: {
      finished: [8, 9, 7, 10, 8, 9, 8, 7, 9, 4, 2, 2],
      added: [9, 8, 9, 10, 9, 8, 10, 9, 11, 14, 16, 15],
      old_open: [6, 6, 7, 7, 8, 9, 10, 11, 13, 17, 21, 24],
    },
    habits: [
      habit("00000000-0000-4000-8000-000000000001", "habit", "Read", 4, [
        null,
        null,
        2,
        3,
        4,
        4,
        3,
        2,
        4,
        4,
        3,
        1,
      ]),
      habit(
        "00000000-0000-4000-8000-000000000002",
        "ritual",
        "Morning",
        7,
        [5, 6, 7, 7, 6, 5, 7, 6, 4, 5, 6, 7],
      ),
    ],
    goals: { active: 5, withoutMeasure: 2, pastDate: 1 },
  }),
  mail: workspaceProgress({
    workspace: "mail",
    periods: weeks,
    series: {
      reply_hours: [11, 9, 12, 10, 8, 11, 10, 9, 12, 10, 11, 9],
      filed: [180, 190, 175, 210, 200, 195, 188, 205, 199, 210, 190, 201],
      moved_back: [3, 2, 2, 1, 2, 1, 1, 0, 1, 1, 0, 1],
    },
  }),
  calendar: workspaceProgress({
    workspace: "calendar",
    periods: weeks,
    series: {
      people_hours: [9, 8, 10, 9, 7, 9, 10, 8, 9, 11, 9, 8],
      evenings_free: [4, 5, 4, 3, 5, 4, 4, 5, 4, 4, 5, 4],
      clashes: [1, 0, 2, 1, 0, 0, 1, 0, 1, 0, 1, 0],
    },
  }),
  finances: workspaceProgress({
    workspace: "finances",
    periods: months,
    series: {
      kept: [30_000, 32_000, 28_000, 31_000, 62_000, 71_000],
      spent: [410_000, 405_000, 420_000, 400_000, 372_000, 365_000],
    },
  }),
  notes: workspaceProgress({
    workspace: "notes",
    periods: weeks,
    series: {
      written: [null, null, null, null, null, null, null, 3, 5, 4, 2, 4],
      returned: [null, null, null, null, null, null, null, 1, 2, 2, 1, 3],
    },
  }),
};

export const overviewFixture: ProgressOverview = progressOverview({
  asOf: "2027-01-02T15:00:00.000Z",
  timeZone: "America/New_York",
  workspaces: progressWorkspaces.map((workspace) => progressFixture[workspace]),
  missing: [],
});
