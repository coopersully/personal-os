// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { allDayEvent, event, mocks, reminder, setup, task } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

async function briefWith(overrides: Record<string, unknown>) {
  const base = await mocks.getDailyBrief();
  mocks.getDailyBrief.mockResolvedValue({ ...base, ...overrides });
}

async function collapsedSchedule() {
  const browser = userEvent.setup();
  setup("/today");
  const schedule = await screen.findByRole(
    "region",
    { name: "Today's calendar" },
    {
      timeout: 5_000,
    },
  );
  await browser.click(within(schedule).getByRole("button", { name: "Collapse schedule" }));
  return { browser, schedule };
}

describe("collapsed Today schedule", () => {
  it("opens the next event from the schedule preview", async () => {
    await briefWith({ now: [], laterToday: [], next: event, allDay: [] });
    const { browser, schedule } = await collapsedSchedule();
    const preview = within(schedule).getByRole("button", { name: /Focus block/ });
    await browser.click(preview);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Focus block");
  });

  it("opens the next scheduled task from the schedule preview", async () => {
    await briefWith({
      now: [],
      laterToday: [],
      next: null,
      allDay: [],
      tasks: [{ ...task, scheduledAt: "2026-07-13T15:00:00.000Z" }],
    });
    const { browser, schedule } = await collapsedSchedule();
    await browser.click(within(schedule).getByRole("button", { name: /Draft brief/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Draft brief")).toBeInTheDocument();
  });

  it("shows only all-day occasions when nothing else is scheduled", async () => {
    await briefWith({ now: [], laterToday: [], next: null, allDay: [allDayEvent], tasks: [] });
    const { schedule } = await collapsedSchedule();
    expect(within(schedule).getByRole("button", { name: /All day Quiet day/ })).toBeVisible();
    expect(within(schedule).queryByText("nothing else scheduled today")).not.toBeInTheDocument();
  });

  it("says the day is clear when nothing is scheduled", async () => {
    await briefWith({ now: [], laterToday: [], next: null, allDay: [], tasks: [] });
    const { schedule } = await collapsedSchedule();
    expect(within(schedule).getByText("nothing else scheduled today")).toBeInTheDocument();
    expect(within(schedule).getByText("your schedule is clear")).toBeInTheDocument();
  });

  it("animates the schedule height when it collapses and expands", async () => {
    const animate = vi.fn(() => ({ cancel: vi.fn() }));
    const originalAnimate = HTMLElement.prototype.animate;
    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    HTMLElement.prototype.getBoundingClientRect = () => ({ height: 240 }) as DOMRect;
    try {
      const { browser, schedule } = await collapsedSchedule();
      await waitFor(() =>
        expect(animate).toHaveBeenCalledWith(
          expect.any(Array),
          expect.objectContaining({ duration: 220 }),
        ),
      );
      await browser.click(within(schedule).getByRole("button", { name: "Expand schedule" }));
      await waitFor(() =>
        expect(animate).toHaveBeenCalledWith(
          expect.any(Array),
          expect.objectContaining({ duration: 280 }),
        ),
      );
    } finally {
      HTMLElement.prototype.animate = originalAnimate;
      HTMLElement.prototype.getBoundingClientRect = originalBounds;
    }
  });

  it("skips the height animation when reduced motion is requested", async () => {
    const animate = vi.fn(() => ({ cancel: vi.fn() }));
    const originalAnimate = HTMLElement.prototype.animate;
    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.animate = animate as unknown as typeof HTMLElement.prototype.animate;
    HTMLElement.prototype.getBoundingClientRect = () => ({ height: 240 }) as DOMRect;
    const matchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        ...matchMedia(query),
        matches: query === "(prefers-reduced-motion: reduce)",
      }),
    });
    try {
      const { schedule } = await collapsedSchedule();
      expect(within(schedule).getByRole("button", { name: "Expand schedule" })).toBeVisible();
      expect(animate).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: matchMedia });
      HTMLElement.prototype.animate = originalAnimate;
      HTMLElement.prototype.getBoundingClientRect = originalBounds;
    }
  });
});

describe("Mac Today", () => {
  it("uses the Mac dashboard with a plain Today title", async () => {
    vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
    mocks.getTodayGlance.mockResolvedValue({
      timeZone: "UTC",
      verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
    });
    setup("/today");
    const appBar = await screen.findByRole(
      "navigation",
      { name: "Top navigation" },
      {
        timeout: 5_000,
      },
    );
    expect(await within(appBar).findByText("Today")).toBeInTheDocument();
    // The Mac dashboard owns its own cards, so the web "up next" column is not rendered.
    expect(screen.queryByRole("heading", { name: "up next" })).not.toBeInTheDocument();
  });
});

describe("Today brief failure", () => {
  it("offers a retry when today's plan cannot load", async () => {
    mocks.getDailyBrief.mockRejectedValue(new Error("Brief unavailable"));
    const browser = userEvent.setup();
    setup("/today");
    const retry = await screen.findByRole(
      "button",
      { name: /Try again|Retry/ },
      {
        timeout: 5_000,
      },
    );
    const calls = mocks.getDailyBrief.mock.calls.length;
    await browser.click(retry);
    await waitFor(() => expect(mocks.getDailyBrief.mock.calls.length).toBeGreaterThan(calls));
  });
});

async function chooseThisWeek() {
  const browser = userEvent.setup();
  setup("/today");
  const queue = await screen.findByRole("complementary", { name: "up next" }, { timeout: 5_000 });
  await browser.click(within(queue).getByRole("button", { name: "Commitment date range: today" }));
  await browser.click(screen.getByRole("radio", { name: "This week" }));
  fireEvent.keyDown(document, { key: "Escape" });
  return queue;
}

describe("Today commitment ranges", () => {
  it("reads every page of open tasks and reminders for the week", async () => {
    mocks.listTasks.mockImplementation(async (query: { cursor?: string }) =>
      query.cursor
        ? {
            items: [
              {
                ...task,
                id: "task-page-2",
                title: "Second page task",
                dueAt: "2026-07-14T16:00:00.000Z",
              },
            ],
            nextCursor: null,
          }
        : { items: [], nextCursor: "tasks-2" },
    );
    mocks.listReminders.mockImplementation(async (query: { cursor?: string }) =>
      query.cursor
        ? {
            items: [
              {
                ...reminder,
                id: "reminder-page-2",
                title: "Second page reminder",
                dueAt: "2026-07-14T17:00:00.000Z",
              },
            ],
            nextCursor: null,
          }
        : { items: [], nextCursor: "reminders-2" },
    );
    const queue = await chooseThisWeek();
    expect(await within(queue).findByText("Second page task")).toBeVisible();
    expect(await within(queue).findByText("Second page reminder")).toBeVisible();
    expect(mocks.listTasks).toHaveBeenCalledWith({
      lifecycle: "open",
      limit: 100,
      cursor: "tasks-2",
    });
    expect(mocks.listReminders).toHaveBeenCalledWith({
      completed: false,
      limit: 100,
      cursor: "reminders-2",
    });
  });

  it.each([
    ["tasks", () => mocks.listTasks.mockRejectedValue(new Error("Tasks unavailable"))],
    ["reminders", () => mocks.listReminders.mockRejectedValue(new Error("Reminders unavailable"))],
  ])("offers a retry when the week's %s cannot load", async (_kind, fail) => {
    fail();
    const queue = await chooseThisWeek();
    const retry = await within(queue)
      .findByRole(
        "button",
        { name: "Try again" },
        {
          timeout: 5_000,
        },
      )
      .catch(() => screen.findByRole("button", { name: "Try again" }));
    expect(retry).toBeInTheDocument();
  });
});
