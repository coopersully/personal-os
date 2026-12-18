// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { macWindow, mocks, setup } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

function shell(container: HTMLElement) {
  return container.querySelector(".app-shell") as HTMLElement;
}

describe("context sidebar width", () => {
  it("restores a collapsed sidebar saved by an earlier session", async () => {
    localStorage.setItem("nohmi.sidebar-width.v1", "40");
    const view = setup("/tasks");
    await screen.findByRole("complementary", { name: "Tasks Sidebar" }, { timeout: 5_000 });
    expect(shell(view.container)).toHaveAttribute("data-sidebar-state", "collapsed");
  });

  it("toggles the sidebar with the keyboard shortcut and remembers the choice", async () => {
    const view = setup("/tasks");
    await screen.findByRole("complementary", { name: "Tasks Sidebar" }, { timeout: 5_000 });
    expect(shell(view.container)).toHaveAttribute("data-sidebar-state", "expanded");
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    await waitFor(() =>
      expect(shell(view.container)).toHaveAttribute("data-sidebar-state", "collapsed"),
    );
    expect(localStorage.getItem("nohmi.sidebar-width.v1")).toBe("48");
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    await waitFor(() =>
      expect(shell(view.container)).toHaveAttribute("data-sidebar-state", "expanded"),
    );
    expect(localStorage.getItem("nohmi.sidebar-width.v1")).toBe("256");
  });

  it("ignores other command shortcuts", async () => {
    setup("/tasks");
    await screen.findByRole("complementary", { name: "Tasks Sidebar" }, { timeout: 5_000 });
    fireEvent.keyDown(window, { key: "j", metaKey: true });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Mac window commands", () => {
  it("toggles the context sidebar from the menu bar", async () => {
    mocks.getTodayGlance.mockResolvedValue({
      timeZone: "UTC",
      verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
    });
    const view = macWindow("/tasks?view=all");
    await screen.findByRole("complementary", { name: "Tasks Sidebar" }, { timeout: 5_000 });
    view.command("sidebar");
    await waitFor(() =>
      expect(shell(view.container)).toHaveAttribute("data-sidebar-state", "collapsed"),
    );
    view.command("sidebar");
    await waitFor(() =>
      expect(shell(view.container)).toHaveAttribute("data-sidebar-state", "expanded"),
    );
  });

  it("opens the task editor from the menu bar", async () => {
    mocks.getTodayGlance.mockResolvedValue({
      timeZone: "UTC",
      verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
    });
    const view = macWindow("/tasks?view=all");
    await screen.findByRole("complementary", { name: "Tasks Sidebar" }, { timeout: 5_000 });
    view.command("task");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

/** JSDOM has no PointerEvent, so send pointer events with mouse button and modifier state. */
function press(target: Element, type: "pointerdown" | "pointerup", init: MouseEventInit = {}) {
  fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
}

describe("Mac quick capture", () => {
  it("opens a new event before the calendar list has loaded", async () => {
    mocks.getTodayGlance.mockResolvedValue({
      timeZone: "UTC",
      verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
    });
    mocks.listCalendars.mockReturnValue(new Promise(() => {}));
    const view = macWindow("/tasks?view=all");
    await screen.findByRole("complementary", { name: "Tasks Sidebar" }, { timeout: 5_000 });
    view.command("event");
    expect(
      await screen.findByRole("dialog", { name: "Shape a block of time" }),
    ).toBeInTheDocument();
  });
});

describe("Mac workspace rail", () => {
  it("opens the workspace where a press is released after sliding across the rail", async () => {
    mocks.getTodayGlance.mockResolvedValue({
      timeZone: "UTC",
      verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
    });
    const view = macWindow("/tasks?view=all");
    const rail = await screen.findByRole(
      "navigation",
      { name: "Workspace navigation" },
      {
        timeout: 5_000,
      },
    );
    const calendar = within(rail).getByRole("link", { name: "Calendar" });
    const mail = within(rail).getByRole("link", { name: "Mail" });
    press(calendar, "pointerdown");
    press(mail, "pointerup");
    await waitFor(() => expect(view.location.value).toBe("/mail"));
  });

  it("ignores modified presses that are released on another workspace", async () => {
    mocks.getTodayGlance.mockResolvedValue({
      timeZone: "UTC",
      verdict: { kind: "clear", count: 0, uncheckedWorkspace: null, lastCheckedAt: null },
    });
    const view = macWindow("/tasks?view=all");
    const rail = await screen.findByRole(
      "navigation",
      { name: "Workspace navigation" },
      {
        timeout: 5_000,
      },
    );
    const calendar = within(rail).getByRole("link", { name: "Calendar" });
    const mail = within(rail).getByRole("link", { name: "Mail" });
    press(calendar, "pointerdown", { metaKey: true });
    press(mail, "pointerup");
    press(calendar, "pointerdown", { ctrlKey: true });
    press(mail, "pointerup");
    press(calendar, "pointerdown", { shiftKey: true });
    press(mail, "pointerup");
    press(calendar, "pointerdown", { altKey: true });
    press(mail, "pointerup");
    press(calendar, "pointerdown");
    press(calendar, "pointerup");
    press(calendar, "pointerdown");
    press(mail, "pointerup", { button: 2 });
    expect(view.location.value).toBe("/tasks?view=all");
  });
});
