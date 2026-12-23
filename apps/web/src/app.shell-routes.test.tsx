// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { ApiClientError } from "@personal-os/api-client";
import type { CalendarEvent } from "@personal-os/domain";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DragEvent as ReactDragEvent } from "react";
import { calendarDragGrabOffset, FatalState, overlapOrbitPoint, startCalendarDrag } from "./app.js";
import { configureFinanceWorkspace, event, mocks, setup, user } from "./app.test-support.js";

// Whole-app renders under coverage instrumentation need more than the default five seconds.
vi.setConfig({ testTimeout: 20_000 });

describe("overlapOrbitPoint", () => {
  it("returns the raw orbit position when no timeline bounds are known", () => {
    expect(overlapOrbitPoint(0, 3, false)).toEqual({ rotation: 0, x: -76, y: 0 });
    expect(overlapOrbitPoint(0, 3, true)).toEqual({ rotation: 0, x: -52, y: 0 });
    expect(overlapOrbitPoint(1, 2, true)).toEqual({ rotation: 4, x: 52, y: 0 });
  });

  it("insets an end-aligned cluster so the widest orbit point stays inside the day", () => {
    const bounds = {
      clusterEndMinute: 13 * 60,
      clusterStartMinute: 12 * 60,
      eventEndMinute: 13 * 60,
      eventStartMinute: 12 * 60,
    };
    const unclamped = overlapOrbitPoint(1, 2, false, bounds);
    const end = overlapOrbitPoint(1, 2, false, { ...bounds, horizontalInset: "end" });
    const start = overlapOrbitPoint(0, 2, false, { ...bounds, horizontalInset: "start" });
    expect(unclamped.x).toBe(76);
    expect(end.x).toBe(0);
    expect(start.x).toBe(0);
  });
});

describe("FatalState", () => {
  it("shows the offline state for a network failure", () => {
    const view = render(<FatalState error={new TypeError("Failed to fetch")} />);
    expect(view.container).not.toHaveTextContent("500");
    expect(screen.getAllByText(/offline|connection|reach/i).length).toBeGreaterThan(0);
  });

  it("maps API statuses to their error pages", () => {
    const view = render(
      <FatalState error={new ApiClientError({ status: 503, code: "unavailable", message: "x" })} />,
    );
    expect(view.container).toHaveTextContent("503");
  });
});

describe("startCalendarDrag", () => {
  it("records the default drag color and offsets when the event has no calendar color", () => {
    const button = document.createElement("button");
    button.getBoundingClientRect = () =>
      ({ top: 100, left: 20, width: 140, height: 60 }) as DOMRect;
    const data = new Map<string, string>();
    const dataTransfer = {
      effectAllowed: "none",
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    } as unknown as DataTransfer;
    const setDragged = vi.fn();
    startCalendarDrag(
      {
        clientX: Number.NaN,
        clientY: Number.NaN,
        currentTarget: button,
        dataTransfer,
      } as unknown as ReactDragEvent<HTMLButtonElement>,
      event as CalendarEvent,
      setDragged,
    );
    expect(setDragged).toHaveBeenCalledWith(event.id);
    expect(dataTransfer.effectAllowed).toBe("move");
    // Non-finite pointer coordinates fall back to the button origin, so the grab offset is zero.
    expect(calendarDragGrabOffset(dataTransfer, event.id)).toBe(0);
  });
});

describe("workspace page titles", () => {
  it.each([
    ["/reminders?view=completed", "Completed reminders"],
    ["/finances/reviews/review-1", "Financial review"],
  ])("names %s as %s", async (path, title) => {
    configureFinanceWorkspace();
    setup(path);
    expect(
      await screen.findByRole("heading", { name: title, level: 1 }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });

  it.each([
    ["/mail/review", "/mail?review=open"],
    ["/finances/review/legacy", "/finances?review=open"],
  ])("sends the retired %s page to the review queue", async (path, destination) => {
    configureFinanceWorkspace();
    const view = setup(path);
    await waitFor(() => expect(view.location.value).toBe(destination), { timeout: 5_000 });
  });
});

describe("workspace search actions", () => {
  it("opens the task editor from Tasks search", async () => {
    const browser = userEvent.setup();
    setup("/tasks");
    await browser.type(await screen.findByRole("combobox", { name: "Search Tasks" }), "new task");
    await browser.click(await screen.findByRole("option", { name: /New task/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("opens the reminder editor from Tasks search", async () => {
    const browser = userEvent.setup();
    setup("/tasks");
    await browser.type(
      await screen.findByRole("combobox", { name: "Search Tasks" }),
      "new reminder",
    );
    await browser.click(await screen.findByRole("option", { name: /New reminder/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("opens a new Mail message from Mail search", async () => {
    const browser = userEvent.setup();
    const view = setup("/mail");
    const appBar = await screen.findByRole("navigation", { name: "Top navigation" });
    await browser.type(
      await within(appBar).findByRole("combobox", { name: "Search Mail" }),
      "new message",
    );
    await browser.click(await screen.findByRole("option", { name: /New message/ }));
    // The composer consumes the compose request and removes it from the URL once open.
    expect(await screen.findByLabelText("To", {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(view.location.value).toBe("/mail");
  });

  it("opens manual transaction entry from Finances search", async () => {
    configureFinanceWorkspace();
    const browser = userEvent.setup();
    const view = setup("/finances");
    const appBar = await screen.findByRole("navigation", { name: "Top navigation" });
    await browser.type(
      await within(appBar).findByRole("combobox", { name: "Search Finances" }),
      "add transaction",
    );
    await browser.click(await screen.findByRole("option", { name: /Add transaction/ }));
    await waitFor(() =>
      expect(view.location.value).toBe("/finances/transactions#finance-add-transaction"),
    );
  });
});

describe("desktop settings panels", () => {
  it.each([
    ["mail", "Mail"],
    ["finances", "Finance"],
    ["calendar", "Calendar"],
    ["tasks", "Task"],
  ])("renders %s settings with desktop controls inside the desktop app", async (page, title) => {
    mocks.isTauri.mockReturnValue(true);
    configureFinanceWorkspace();
    setup(`/settings?page=${page}`);
    expect(
      await screen.findByRole(
        "heading",
        { name: `${title} Settings`, level: 1 },
        { timeout: 5_000 },
      ),
    ).toBeInTheDocument();
  });

  it("redirects desktop-only Settings pages outside the desktop app", async () => {
    const view = setup("/settings?page=notifications");
    await waitFor(() => expect(view.location.value).toBe("/settings?page=desktop"));
  });

  it.each([
    ["rituals", "Rituals"],
    ["rituals&subpage=ritual-morning", "Morning"],
    ["rituals&subpage=ritual-evening", "Evening"],
    ["rituals&subpage=ritual-history", "History"],
  ])("renders the %s ritual settings page", async (page, title) => {
    setup(`/settings?page=${page}`);
    expect(
      await screen.findByRole("heading", { name: title, level: 1 }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });
});

describe("a Finances-only account", () => {
  beforeEach(() => {
    configureFinanceWorkspace();
    mocks.getMe.mockResolvedValue({ ...user, workspaces: ["finances"] });
  });

  it.each(["/today", "/tasks?view=all", "/messages", "/settings?page=mail"])(
    "sends %s to Finances",
    async (path) => {
      const { location } = setup(path);
      await waitFor(() => expect(location.value).toBe("/finances"));
      const rail = await screen.findByRole("navigation", { name: "Workspace navigation" });
      expect(
        within(rail)
          .getAllByRole("link")
          .map((link) => link.getAttribute("aria-label")),
      ).toEqual(["Finances", "Settings"]);
    },
  );

  it("offers only its own settings and reads no other workspace", async () => {
    for (const read of [mocks.listConnectors, mocks.listCalendars]) read.mockClear();
    setup("/settings?page=profile");
    await screen.findAllByRole("link", { name: "Security & Access" });
    const links = (name: string) => screen.queryAllByRole("link", { name: new RegExp(`^${name}`) });
    for (const kept of ["Profile", "Connections", "Finances", "Desktop App"])
      expect(links(kept).length, kept).toBeGreaterThan(0);
    for (const hidden of ["Mail", "Tasks", "Calendar", "Memory", "Rituals", "Activity Log"])
      expect(links(hidden), hidden).toEqual([]);
    expect(mocks.listConnectors).not.toHaveBeenCalled();
    expect(mocks.listCalendars).not.toHaveBeenCalled();
  });

  it("has no Setup under Profile, which it cannot open", async () => {
    setup("/settings?page=profile");
    const [profile] = await screen.findAllByRole("link", { name: "Profile" });
    fireEvent.contextMenu(profile as HTMLElement);
    expect(screen.queryByRole("menuitem", { name: "Setup" })).toBeNull();
  });

  it.each(["mail", "today", "task"])("ignores the Mac %s command", async (command) => {
    const { location } = setup("/settings?page=profile");
    await screen.findAllByRole("link", { name: "Security & Access" });
    window.dispatchEvent(new CustomEvent("nohmi-command", { detail: command, cancelable: true }));
    expect(location.value).toBe("/settings?page=profile");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers no empty settings section on a phone", async () => {
    const wide = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        ...wide(query),
        matches: query === "(max-width: 900px)",
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    });
    try {
      setup("/settings?navigation=personal");
      const sections = await screen.findByRole("navigation", { name: "Workspace sections" });
      expect(within(sections).queryByRole("link", { name: /personal/i })).toBeNull();
      expect(within(sections).getByRole("link", { name: /account/i })).toBeInTheDocument();
      expect(await screen.findByText("Daily defaults")).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", { configurable: true, value: wide });
    }
  });
});
