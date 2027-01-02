// @vitest-environment jsdom

import type { ProgressWorkspace, Task, WorkspaceProgress } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProgressOverviewPage } from "./overview-page";
import { overviewFixture, progressFixture } from "./progress-fixture";
import { oldTasks, readKept } from "./sort-page";
import { WorkspaceProgressPage } from "./workspace-page";

vi.mock("../../components/workspace-chrome", () => import("../../../test/workspace-chrome"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  width: 1240,
  params: {} as Record<string, string>,
  stored: new Map<string, string>(),
  router: {
    navigate: vi.fn(),
    push: vi.fn(),
    canGoBack: vi.fn(() => true),
    replace: vi.fn(),
    setParams: vi.fn(),
    back: vi.fn(),
  },
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: vi.fn() }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  // Drawings wait for their width, which the browser stand-in never measures.
  const View = ({
    onLayout,
    ...props
  }: Parameters<typeof native.View>[0] & { onLayout?: (event: unknown) => void }) => {
    // biome-ignore lint/correctness/useExhaustiveDependencies: a view is measured once.
    useEffect(() => {
      onLayout?.({ nativeEvent: { layout: { width: h.width, height: 100 } } });
    }, []);
    return <native.View {...props} />;
  };
  return {
    ...native,
    View,
    Platform: { OS: "ios" },
    Alert: { alert: vi.fn() },
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
  };
});
vi.mock("react-native-svg", () => ({
  default: "svg",
  Circle: "circle",
  ClipPath: "clipPath",
  Defs: "defs",
  G: "g",
  Line: "line",
  LinearGradient: "linearGradient",
  Path: "path",
  RadialGradient: "radialGradient",
  Rect: "rect",
  Stop: "stop",
  Text: "text",
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({
  router: h.router,
  useLocalSearchParams: () => h.params,
  useFocusEffect: vi.fn(),
  Stack: { Screen: () => null },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/device-storage", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void h.stored.set(key, value),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

const sortKind = { kind: "sort_old_tasks", resting: true };
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-02T17:00:00Z"), toFake: ["Date"] });
  h.params = {};
  h.stored.clear();
  h.api = {
    getProgress: vi.fn().mockResolvedValue(overviewFixture),
    getWorkspaceProgress: vi.fn(async (workspace: ProgressWorkspace) => progressFixture[workspace]),
    listProgressRecords: vi.fn().mockResolvedValue({ records: [], total: 0 }),
    restProgress: vi.fn().mockResolvedValue(undefined),
    listTasks: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    trashTask: vi.fn(),
    restoreTask: vi.fn(),
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});
const wrap = (children: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      {children}
    </QueryClientProvider>,
  );
const open = (
  workspace: ProgressWorkspace,
  params: Record<string, string> = {},
  view?: Partial<WorkspaceProgress>,
) => {
  h.params = params;
  if (view)
    h.api.getWorkspaceProgress?.mockResolvedValue({ ...progressFixture[workspace], ...view });
  return wrap(<WorkspaceProgressPage workspace={workspace} />);
};
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const progressPath = (workspace: ProgressWorkspace, params = {}) => ({
  pathname: `/${workspace}/progress`,
  params,
});

describe("a workspace's Progress page", () => {
  it("says how Tasks is going, with each number beside the usual one", async () => {
    open("tasks");
    const view = progressFixture.tasks;
    await heading(view.title);
    expect(screen.getByText(/^Solid is finished, dashed is added\./)).toBeTruthy();
    expect(screen.getByLabelText(/^Finished\. .*Dec 21, 2, 15 added$/)).toBeTruthy();
    fireEvent.click(button("Finished. Usually 8 a week"));
    expect(h.router.push).toHaveBeenLastCalledWith(progressPath("tasks", { measure: "finished" }));
    fireEvent.click(button(/^Habits and rituals/));
    expect(h.router.push).toHaveBeenLastCalledWith(progressPath("tasks", { view: "habits" }));
    expect(screen.getByText("5 active, 2 without a measure, 1 past their date")).toBeTruthy();
    fireEvent.click(button(/^Goals/));
    expect(h.router.navigate).toHaveBeenCalledWith("/tasks/goals");
  });

  it("opens the work behind its suggestion, and keeps asking until that is done", async () => {
    open("tasks");
    await heading(progressFixture.tasks.title);
    const { question, yes } = progressFixture.tasks.suggestion ?? { question: "", yes: "" };
    fireEvent.click(button(new RegExp(`^${yes}`)));
    await waitFor(() => expect(h.router.push).toHaveBeenCalledWith("/tasks/progress?view=sort"));
    expect(h.api.restProgress).not.toHaveBeenCalled();
    expect(screen.getByText(question)).toBeTruthy();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it("puts the suggestion away on Not now, and Undo brings it back", async () => {
    open("tasks");
    await heading(progressFixture.tasks.title);
    h.api.getWorkspaceProgress?.mockResolvedValue({ ...progressFixture.tasks, suggestion: null });
    fireEvent.click(button(/^Not now/));
    await waitFor(() => expect(h.api.restProgress).toHaveBeenCalledWith(sortKind));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Put away for four weeks", expect.anything()),
    );
    const undo = () => h.toast.success.mock.calls.at(-1)?.[1].action.onClick();
    await act(async () => undo());
    await waitFor(() =>
      expect(h.api.restProgress).toHaveBeenLastCalledWith({ ...sortKind, resting: false }),
    );
  });

  it("says when Undo didn't work", async () => {
    open("tasks");
    await heading(progressFixture.tasks.title);
    fireEvent.click(button(/^Not now/));
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    h.api.restProgress?.mockRejectedValue(new Error("offline"));
    await act(async () => h.toast.success.mock.calls.at(-1)?.[1].action.onClick());
    await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  });

  it("opens Months from every number in Finances", async () => {
    open("finances");
    await heading(progressFixture.finances.title);
    fireEvent.click(button(/^Kept\./));
    fireEvent.click(button(/^Months/));
    expect(h.router.push.mock.calls.map(([to]) => to.pathname)).toEqual([
      "/finances/months",
      "/finances/months",
    ]);
  });

  it.each(["mail", "calendar"] as const)("draws %s against its usual line", async (workspace) => {
    open(workspace);
    await heading(progressFixture[workspace].title);
    expect(screen.queryByText("Also here")).toBeNull();
  });

  it("says it is too early while there is little to go on", async () => {
    open("notes");
    await heading("Too early to tell");
    expect(screen.getAllByText("Too early to compare").length).toBeGreaterThan(0);
  });

  it("opens on its words alone while nothing is known", async () => {
    const measures = progressFixture.notes.measures.map((measure) => ({
      ...measure,
      values: measure.values.map(() => null),
      recent: null,
    }));
    open("notes", {}, { measures });
    await heading("Too early to tell");
    expect(screen.queryByLabelText(/^Notes written\. Nov/)).toBeNull();
    cleanup();
    open("notes", { measure: "written" }, { measures });
    await screen.findByRole("heading", { level: 2, name: "Notes written" });
  });

  it("offers to try again when it can't be read", async () => {
    h.api.getWorkspaceProgress?.mockRejectedValueOnce(new Error("offline"));
    open("mail");
    await heading("I couldn’t load your progress");
    fireEvent.click(button("Try again"));
    await heading(progressFixture.mail.title);
  });
});

describe("the records behind a number", () => {
  it("lists them week by week, newest first, and opens one", async () => {
    h.api.listProgressRecords?.mockImplementation(async (_w, _m, period) =>
      period === "2026-12-21"
        ? {
            records: [
              {
                id: "1",
                title: "Book a dentist",
                at: "2026-12-22T15:00:00.000Z",
                path: "/tasks?task=1",
              },
              { id: "2", title: "Removed page", at: "2026-12-21T15:00:00.000Z", path: null },
            ],
            total: 1_202,
          }
        : { records: [], total: 0 },
    );
    open("tasks", { measure: "finished" });
    await heading("Finished: 2 a week lately");
    expect(screen.getByText("Tasks that repeat aren’t counted.")).toBeTruthy();
    await screen.findByText("Book a dentist");
    expect(screen.getByText("And 1,200 more")).toBeTruthy();
    expect(screen.getByText("Dec 21 to 27")).toBeTruthy();
    expect(screen.getAllByText("None this week")).toHaveLength(2);
    expect(h.api.listProgressRecords?.mock.calls.map((call) => call[2])).toEqual([
      "2026-12-21",
      "2026-12-14",
      "2026-12-07",
    ]);
    fireEvent.click(button(/^Book a dentist/));
    expect(h.router.push).toHaveBeenCalledWith("/tasks?task=1");
  });

  it("asks once for a running count", async () => {
    open("tasks", { measure: "old_open" });
    await heading("24 have waited over 60 days");
    await waitFor(() => expect(h.api.listProgressRecords).toHaveBeenCalledOnce());
  });

  it("names a week that crosses into the next month", async () => {
    open(
      "tasks",
      { measure: "finished" },
      {
        periods: progressFixture.tasks.periods.map((_, i) =>
          i === 11 ? "2026-12-28" : `2026-11-${10 + i}`,
        ),
      },
    );
    expect(await screen.findByText("Dec 28 to Jan 3")).toBeTruthy();
  });

  it("offers to try again, for the page or for one week", async () => {
    h.api.getWorkspaceProgress?.mockRejectedValueOnce(new Error("offline"));
    h.api.listProgressRecords?.mockRejectedValueOnce(new Error("offline"));
    open("mail", { measure: "reply_hours" });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { level: 2, name: /^Time to reply/ });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getAllByText("None this week")).toHaveLength(3));
  });

  it("names itself when the address holds a number that doesn't exist", async () => {
    open("notes", { measure: "nope" });
    await waitFor(() => expect(h.api.getWorkspaceProgress).toHaveBeenCalled());
    expect(screen.getByRole("heading", { level: 2, name: "Progress" })).toBeTruthy();
    expect(h.api.listProgressRecords).not.toHaveBeenCalled();
  });
});

describe("habits and rituals", () => {
  it("shows each one's weeks", async () => {
    open("tasks", { view: "habits" });
    expect(await screen.findByLabelText(/^Read\. Oct 19, 2 of 4\..*Dec 21, 1 of 4$/)).toBeTruthy();
    expect(screen.getByText("Good week 2, great week 4")).toBeTruthy();
  });
  it("says what is paused, and a target too small to halve", async () => {
    const weeks = (target: number) => [null, { done: 1, target }];
    const id = "00000000-0000-4000-8000-000000000009";
    open(
      "tasks",
      { view: "habits" },
      {
        habits: [
          { id, kind: "habit", name: "Call home", paused: false, weeks: weeks(1) },
          {
            id: `${id.slice(0, -1)}8`,
            kind: "habit",
            name: "Run",
            paused: true,
            weeks: [null, null],
          },
        ],
      },
    );
    expect(await screen.findByText("1 a week")).toBeTruthy();
    expect(screen.getByText("Paused")).toBeTruthy();
  });
  it("offers to try again", async () => {
    h.api.getWorkspaceProgress?.mockRejectedValueOnce(new Error("offline"));
    open("tasks", { view: "habits" }, undefined);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Read")).toBeTruthy();
  });
});

describe("sorting old tasks", () => {
  const task = (id: string, createdAt: string, more: Partial<Task> = {}) =>
    ({
      id,
      title: `Task ${id}`,
      createdAt,
      dueAt: null,
      recurrence: null,
      revision: 3,
      ...more,
    }) as Task;
  const old = task("a", "2026-09-01T12:00:00.000Z");
  const older = task("b", "2026-08-01T12:00:00.000Z", { dueAt: "2026-08-20T12:00:00.000Z" });

  it("takes what has waited over 60 days and doesn't repeat, oldest first", () => {
    const now = new Date("2027-01-02T12:00:00Z");
    const weekly = task("c", "2026-08-01T12:00:00.000Z", { recurrence: {} as Task["recurrence"] });
    const fresh = task("d", "2026-12-20T12:00:00.000Z");
    const shared = task("e", "2026-08-01T12:00:00.000Z", { assigneeUserId: "someone" });
    expect(oldTasks([shared], now)).toEqual([]);
    expect(oldTasks([old, weekly, fresh, older], now).map(({ id }) => id)).toEqual(["b", "a"]);
  });
  it("forgets what was kept after 60 days, and anything unreadable", () => {
    expect(readKept('{"a":"2026-12-30","b":"2026-10-01"}', "2027-01-02")).toEqual({
      a: "2026-12-30",
    });
    expect(readKept("{", "2027-01-02")).toEqual({});
    expect(readKept(null, "2027-01-02")).toEqual({});
  });

  it("keeps one, removes one with Undo, then rests the suggestion", async () => {
    h.api.listTasks
      ?.mockResolvedValueOnce({ items: [old], nextCursor: "next" })
      .mockResolvedValueOnce({ items: [older], nextCursor: null })
      .mockResolvedValue({ items: [older], nextCursor: null });
    h.api.trashTask?.mockResolvedValue({ revision: 4 });
    open("tasks", { view: "sort" });
    await heading("Still want to do these?");
    expect(screen.getByText("Keep “Task b”?")).toBeTruthy();
    fireEvent.click(button(/^Keep task/));
    await waitFor(() => expect(h.stored.size).toBe(1));
    expect([...h.stored.values()][0]).toBe('{"b":"2027-01-02"}');
    await screen.findByText("Keep “Task a”?");
    expect(h.api.restProgress).not.toHaveBeenCalled();
    await waitFor(() => expect(button(/^Remove task/)).toBeEnabled());
    fireEvent.click(button(/^Remove task/));
    await waitFor(() => expect(h.api.trashTask).toHaveBeenCalledWith("a", { expectedRevision: 3 }));
    await heading("All sorted");
    await waitFor(() => expect(h.api.restProgress).toHaveBeenCalledWith(sortKind));
    h.api.restoreTask?.mockResolvedValue({});
    await act(async () => h.toast.success.mock.calls.at(-1)?.[1].action.onClick());
    await waitFor(() =>
      expect(h.api.restoreTask).toHaveBeenCalledWith("a", { expectedRevision: 4 }),
    );
    // The offer comes back with the task.
    await waitFor(() =>
      expect(h.api.restProgress).toHaveBeenLastCalledWith({ ...sortKind, resting: false }),
    );
  });

  it("takes back a kept task on Undo", async () => {
    h.api.listTasks?.mockResolvedValue({ items: [old], nextCursor: null });
    open("tasks", { view: "sort" });
    await heading("Still want to do these?");
    fireEvent.click(button(/^Keep task/));
    await heading("All sorted");
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    await act(async () => h.toast.success.mock.calls.at(-1)?.[1].action.onClick());
    await heading("Still want to do these?");
    expect([...h.stored.values()][0]).toBe("{}");
    await waitFor(() =>
      expect(h.api.restProgress.mock.calls).toEqual([
        [sortKind],
        [{ ...sortKind, resting: false }],
      ]),
    );
  });

  it("rests the suggestion when everything was kept on an earlier visit", async () => {
    h.stored.set("personal-os.progress-kept.v1.owner", '{"a":"2026-12-30"}');
    h.api.listTasks?.mockResolvedValue({ items: [old], nextCursor: null });
    open("tasks", { view: "sort" });
    await heading("All sorted");
    await waitFor(() => expect(h.api.restProgress).toHaveBeenCalledWith(sortKind));
  });

  it("offers to try again", async () => {
    h.api.listTasks?.mockRejectedValueOnce(new Error("offline"));
    open("tasks", { view: "sort" });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await heading("All sorted");
  });
});

describe("every workspace at once", () => {
  it("names the one that could use a hand first, and opens it", async () => {
    wrap(<ProgressOverviewPage />);
    await heading("Three are fine, Tasks could use a hand");
    expect(
      screen.getByLabelText(
        "Tasks could use a hand. Mail is steady. Calendar is steady. Finances is better than usual. Notes is too early to tell",
      ),
    ).toBeTruthy();
    fireEvent.click(button(/^Tasks could use a hand/));
    expect(h.router.push).toHaveBeenCalledWith(progressPath("tasks"));
  });
  it("names a workspace it couldn't read", async () => {
    h.api.getProgress?.mockResolvedValue({
      ...overviewFixture,
      missing: [{ workspace: "mail", reason: "unavailable" }],
    });
    wrap(<ProgressOverviewPage />);
    expect(await screen.findByText("Mail couldn’t be read right now.")).toBeTruthy();
  });
  it("offers to try again", async () => {
    h.api.getProgress?.mockRejectedValueOnce(new Error("offline"));
    wrap(<ProgressOverviewPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await heading(overviewFixture.title);
  });
});
