// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import type { User } from "@personal-os/domain";
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import {
  allDayEvent,
  dragDataTransfer,
  dragOverCalendarEvent,
  event,
  iconMarkup,
  id,
  mailbox,
  mailThread,
  mocks,
  now,
  secondId,
  secondMailThread,
  setup,
  thirdId,
  user,
} from "./app.test-support.js";
import { StarIcon } from "./components/icons.js";

describe("Personal OS web app", () => {
  it("keeps the event start under its original grid position when dragging from its middle", async () => {
    mocks.listEvents.mockResolvedValue([event]);
    setup("/calendar");
    const focusBlock = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const monday = screen.getByRole("region", { name: "Monday timeline" });
    Object.defineProperty(focusBlock, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 672, height: 48, left: 0, right: 200, top: 624, width: 200 }),
    });
    Object.defineProperty(monday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const transfer = dragDataTransfer();
    const dragStart = createEvent.dragStart(focusBlock, { dataTransfer: transfer });
    Object.defineProperty(dragStart, "clientY", { value: 648 });
    fireEvent(focusBlock, dragStart);
    const protectedTransfer = {
      ...transfer,
      getData: () => "",
    } as DataTransfer;
    dragOverCalendarEvent(monday, protectedTransfer, 648);

    expect(screen.getByRole("status")).toHaveAccessibleName("Move to Mon, Jul 13 at 1 PM");
  });

  it("leaves an empty origin and shows the target time on the held event", async () => {
    mocks.listEvents.mockResolvedValue([event]);
    setup("/calendar");
    const focusBlock = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const monday = screen.getByRole("region", { name: "Monday timeline" });
    Object.defineProperty(focusBlock, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 672, height: 48, left: 0, right: 200, top: 624, width: 200 }),
    });
    Object.defineProperty(monday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const transfer = dragDataTransfer();
    const dragStart = createEvent.dragStart(focusBlock, { dataTransfer: transfer });
    Object.defineProperties(dragStart, {
      clientX: { value: 100 },
      clientY: { value: 648 },
    });
    fireEvent(focusBlock, dragStart);
    expect(focusBlock).toHaveClass("is-dragging");
    expect(focusBlock).toHaveTextContent("Focus block");

    dragOverCalendarEvent(monday, transfer, 648);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(document.querySelector(".calendar-drag-overlay")).toHaveTextContent("Mon, Jul 131 PM");
  });

  it("preserves an explicit Follow-off link when Calendar first loads on today", async () => {
    const view = setup("/calendar?date=2026-07-13&follow=0");
    await screen.findByRole("region", { name: "Monday timeline" });

    await waitFor(() => expect(view.location.value).toContain("follow=0"));
  });

  it("keeps clipboard failures recoverable and confirms cutting a calendar event", async () => {
    const browser = userEvent.setup();
    setup("/calendar?view=day&date=2026-07-13");
    const item = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("clipboard denied"));
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Cut event" }));
    expect(
      await screen.findByText("Couldn’t copy this event. Check clipboard access and try again."),
    ).toBeInTheDocument();
    expect(mocks.deleteEvent).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    write.mockResolvedValue(undefined);
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Copy event" }));
    expect(await screen.findByText("Event copied.")).toBeInTheDocument();
    expect(write).toHaveBeenCalledWith(JSON.stringify(event));
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Cut event" }));
    const dialog = await screen.findByRole("dialog", { name: "Cut event?" });
    expect(mocks.deleteEvent).not.toHaveBeenCalled();
    await browser.click(within(dialog).getByRole("button", { name: "Cut event" }));
    await waitFor(() => expect(mocks.deleteEvent).toHaveBeenCalledWith(id));
  });

  it("validates pasted calendar data before writing and supports duplicate and delete commands", async () => {
    const browser = userEvent.setup();
    setup("/calendar?view=day&date=2026-07-13");
    await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const timeline = screen.getByRole("region", { name: "24-hour schedule with 15-minute marks" });
    const read = vi
      .spyOn(navigator.clipboard, "readText")
      .mockRejectedValueOnce(new Error("clipboard denied"));
    fireEvent.contextMenu(timeline, { clientY: 128 });
    await browser.click(await screen.findByRole("menuitem", { name: "Paste event" }));
    expect(
      await screen.findByText("Couldn’t read the clipboard. Check clipboard access and try again."),
    ).toBeInTheDocument();
    expect(mocks.createEvent).not.toHaveBeenCalled();
    for (const invalid of [
      "not JSON",
      JSON.stringify({ title: "Incomplete" }),
      JSON.stringify({ ...event, startsAt: "invalid date" }),
    ]) {
      toast.dismiss();
      read.mockResolvedValueOnce(invalid);
      fireEvent.contextMenu(timeline, { clientY: 128 });
      await browser.click(await screen.findByRole("menuitem", { name: "Paste event" }));
      await waitFor(() => expect(read).toHaveBeenCalled());
      expect(
        (await screen.findAllByText("Copy an event from nohmi before pasting it here.")).length,
      ).toBeGreaterThan(0);
      expect(mocks.createEvent).not.toHaveBeenCalled();
    }
    mocks.createEvent.mockRejectedValueOnce(new Error("Network lost"));
    read.mockResolvedValueOnce(JSON.stringify(event));
    fireEvent.contextMenu(timeline, { clientY: 128 });
    await browser.click(await screen.findByRole("menuitem", { name: "Paste event" }));
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: event.title }),
      ),
    );
    const pasteFailure = await screen.findByText(
      /Couldn’t confirm whether we could paste this event/,
    );
    expect(pasteFailure.closest("[data-sonner-toast]")).not.toBeNull();
    expect(timeline).not.toContainElement(pasteFailure);
    mocks.createEvent.mockRejectedValueOnce(new Error("Network lost"));
    const item = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Duplicate event" }));
    const duplicateFailure = await screen.findByText(
      /Couldn’t confirm whether we could duplicate this event/,
    );
    expect(duplicateFailure.closest("[data-sonner-toast]")).not.toBeNull();
    expect(timeline).not.toContainElement(duplicateFailure);
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Focus block copy" }),
      ),
    );
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Delete event" }));
    expect(mocks.deleteEvent).not.toHaveBeenCalled();
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Delete event?" })).getByRole("button", {
        name: "Delete event",
      }),
    );
    await waitFor(() => expect(mocks.deleteEvent).toHaveBeenCalledWith(id));
    fireEvent.contextMenu(timeline, { clientY: 128 });
    await browser.click(await screen.findByRole("menuitem", { name: "New event here" }));
    expect(await screen.findByLabelText("Title")).toBeInTheDocument();
  });

  it("keeps Calendar deep-link views transient and saves explicit view choices", async () => {
    const view = setup("/calendar?view=day&date=2026-07-13&follow=0");
    const browser = userEvent.setup();
    await screen.findByRole("button", { name: "Calendar view: day" });
    expect(mocks.updateWorkspaceSettings).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Calendar view: day" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    await waitFor(() =>
      expect(mocks.updateWorkspaceSettings).toHaveBeenCalledWith("calendar", {
        expectedRevision: 0,
        preferences: { calendarView: "month" },
      }),
    );
    view.unmount();
  });

  it("navigates calendar views, follow state, event controls, and dates", async () => {
    const view = setup("/calendar");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Calendar view: week" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "July 12–18, 2026",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Calendar controls" })).toBeInTheDocument();
    await screen.findByText("Focus block");
    expect(screen.getByRole("button", { name: /2 of 3 calendars/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Calendar Sidebar" }),
    ).not.toBeInTheDocument();
    expect(document.querySelector('[aria-current="date"]')).toBeInTheDocument();
    const weekCalendar = document.querySelector(".week-calendar") as HTMLDivElement;
    const weekToday = weekCalendar.querySelector(
      'button[aria-current="date"]',
    ) as HTMLButtonElement;
    Object.defineProperty(weekCalendar, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(weekCalendar, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(weekCalendar, "scrollLeft", {
      configurable: true,
      value: 0,
      writable: true,
    });
    Object.defineProperty(weekCalendar, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 400, height: 400, left: 0, right: 900, top: 0, width: 900 }),
    });
    Object.defineProperty(weekToday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 30, height: 30, left: 760, right: 800, top: 0, width: 40 }),
    });
    await browser.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() => expect(weekCalendar.scrollLeft).toBeGreaterThan(0));
    // Today is an action, not a toggle, so follow state lives in the route the
    // calendar grid reads rather than a pressed state on the app-bar button.
    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed");
    expect(view.location.value).toContain("follow=1");
    fireEvent.scroll(weekCalendar, { target: { scrollTop: 0 } });
    await waitFor(() => expect(view.location.value).toContain("follow=0"));
    fireEvent.scroll(weekCalendar, { target: { scrollTop: 0 } });
    expect(screen.getByText("12 AM")).toBeInTheDocument();
    expect(screen.getByText("12:30 AM")).toBeInTheDocument();
    expect(screen.getByText("11:30 PM")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Current time"),
    );
    const focusBlock = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    expect(focusBlock).toHaveStyle({
      "--calendar-event-height": "48px",
      "--calendar-event-top": "624px",
    });
    await browser.click(screen.getByRole("button", { name: /All day Quiet day/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "Create event" }));
    expect(screen.getByLabelText("Title")).toHaveFocus();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: /^1:00 PM Focus block/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "Choose date" }));
    const datePicker = screen.getByRole("region", { name: "Calendar date picker" });
    await browser.click(within(datePicker).getByRole("button", { name: /July 29/ }));
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "24-hour schedule with 15-minute marks" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Today" }));
    expect(await screen.findByRole("timer")).toBeInTheDocument();
    const dayTimelineScroll = document.querySelector(".calendar-timeline-scroll") as HTMLDivElement;
    Object.defineProperty(dayTimelineScroll, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(dayTimelineScroll, "scrollHeight", { configurable: true, value: 1152 });
    fireEvent.scroll(dayTimelineScroll, { target: { scrollTop: 0 } });
    await waitFor(() => expect(view.location.value).toContain("follow=0"));
    fireEvent.scroll(dayTimelineScroll, { target: { scrollTop: 0 } });
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Week" }));
    expect(await screen.findByRole("region", { name: "Monday timeline" })).toBeInTheDocument();

    mocks.listEvents.mockResolvedValue([
      event,
      allDayEvent,
      {
        ...event,
        id: thirdId,
        title: "Planning",
        location: null,
        startsAt: "2026-07-12T23:30:00.000Z",
        endsAt: "2026-07-13T00:30:00.000Z",
      },
      {
        ...event,
        id: "44444444-4444-4444-8444-444444444444",
        title: "Review",
        startsAt: "2026-07-13T23:30:00.000Z",
        endsAt: "2026-07-14T00:30:00.000Z",
      },
    ]);
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    expect(await screen.findByText("+1 more")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Choose date" }));
    await browser.click(
      within(screen.getByRole("region", { name: "Calendar date picker" })).getByRole("button", {
        name: "Go to the Previous Month",
      }),
    );
    await browser.click(
      within(screen.getByRole("region", { name: "Calendar date picker" })).getByRole("button", {
        name: "Go to the Next Month",
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: /All day Quiet day/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "View Monday, July 13, 2026" }));
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
  }, 30_000);

  it("filters Tasks across active and history views and opens reminder dialogs", async () => {
    setup("/tasks");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "All" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("Test reminder")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Reminder Something to remember" }));
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("link", { name: "History" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.selectOptions(screen.getByLabelText("Show"), "completed");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(screen.getByRole("button", { name: "Tasks view: History" })).toBeInTheDocument();
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      sort: "default",
      group: "none",
      view: "history",
      kind: "reminder",
      status: "completed",
      limit: 50,
    });
    await browser.click(screen.getByRole("link", { name: "All" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(screen.getByRole("button", { name: "Tasks view: All tasks" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Open Test reminder" }));
    await browser.click(screen.getByRole("button", { name: "Close" }));
  });

  it("navigates Calendar through Tasks and Today to Settings activity", async () => {
    setup("/calendar");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Calendar view: week" })).toBeInTheDocument();
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Tasks",
      }),
    );
    expect(await screen.findByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Today at a Glance",
      }),
    );
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    );
    const accountSidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(within(accountSidebar).getByRole("link", { name: "Activity Log" }));
    expect(await screen.findByText("Reminder · created")).toBeInTheDocument();
    expect(screen.getByText("Agent", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Connector", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("System", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("You", { exact: true })).toBeInTheDocument();
  });

  it("keeps Activity search results and URL state aligned", async () => {
    const view = setup("/settings?section=activity");
    const browser = userEvent.setup();
    try {
      expect(await screen.findByText("Reminder · created")).toBeInTheDocument();
    } catch (error) {
      let diagnostic = "diagnostic-unavailable";
      try {
        const [pathname, search = ""] = (view.location.value.split("#")[0] ?? "").split("?");
        const params = new URLSearchParams(search);
        const state = view.queryClient
          .getQueryCache()
          .findAll({ queryKey: ["activity"], exact: true })[0]?.state;
        const status = state?.status;
        const fetchStatus = state?.fetchStatus;
        const serialized = JSON.stringify({
          canonicalActivity:
            pathname === "/settings" && params.get("page") === "activity" && !params.has("section"),
          legacyActivity: pathname === "/settings" && params.get("section") === "activity",
          hasSearch: params.has("q"),
          query: {
            status: status && ["pending", "success", "error"].includes(status) ? status : "absent",
            fetchStatus:
              fetchStatus && ["fetching", "paused", "idle"].includes(fetchStatus)
                ? fetchStatus
                : "absent",
            errorPresent: state?.error != null,
            dataCount: Array.isArray(state?.data) ? Math.min(999, state.data.length) : 0,
          },
          listActivityCalls: Math.min(999, mocks.listActivity.mock.calls.length),
          activityRegionPresent: !!view.container.querySelector('[aria-label="Activity history"]'),
          loadingPresent: !!view.container.querySelector('[aria-label="Loading activity"]'),
          recoveryPresent: screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length > 0,
        });
        if (serialized.length <= 1024) diagnostic = serialized;
      } catch {
        // Preserve the original assertion if bounded observation fails.
      }
      try {
        console.error("activity-readiness-v1", diagnostic);
      } catch {
        // Diagnostic delivery must not replace the original assertion error.
      }
      throw error;
    }
    const activitySearch = screen.getByRole("searchbox", { name: "Search activity" });
    await browser.type(activitySearch, "system");
    expect(view.location.value).toBe("/settings?page=activity&q=system");
    expect(await screen.findByText("System", { exact: true })).toBeInTheDocument();
    expect(screen.queryByText("Agent", { exact: true })).not.toBeInTheDocument();
    await browser.clear(activitySearch);
    expect(view.location.value).toBe("/settings?page=activity");
    expect(await screen.findByText("Agent", { exact: true })).toBeInTheDocument();
    await browser.type(activitySearch, "no matching audit material");
    expect(await screen.findByText("No matching activity")).toBeInTheDocument();
    await browser.clear(activitySearch);
  });

  it("manages calendars and connector accounts from Settings", async () => {
    setup("/settings?page=activity");
    const browser = userEvent.setup();
    const accountSidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(within(accountSidebar).getByRole("link", { name: "Profile" }));
    expect(await screen.findByRole("heading", { name: "Profile", level: 1 })).toBeInTheDocument();
    const settingsSidebar = screen.getByRole("complementary", {
      name: "Account utility navigation",
    });
    const settingsNavigation = within(settingsSidebar);
    expect(settingsNavigation.queryByRole("link", { name: "Invitations" })).not.toBeInTheDocument();
    await browser.click(settingsNavigation.getByRole("link", { name: "Calendar" }));
    await browser.click(screen.getByRole("switch", { name: "Hide Personal" }));
    await waitFor(() => expect(mocks.setCalendarSelected).toHaveBeenCalledWith(id, false));
    await browser.click(screen.getByRole("button", { name: "Delete Personal" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete calendar",
      }),
    );
    await waitFor(() => expect(mocks.deleteCalendar).toHaveBeenCalledWith(id, expect.anything()));
    await browser.click(screen.getByRole("button", { name: "Local calendar" }));
    await browser.type(screen.getByLabelText("Calendar name"), "Side project");
    await browser.click(screen.getByRole("button", { name: "Create calendar" }));
    await waitFor(() => expect(mocks.createCalendar).toHaveBeenCalled());

    await browser.click(settingsNavigation.getByRole("link", { name: "Connections" }));
    await browser.click(screen.getByRole("button", { name: "Sync Google" }));
    await waitFor(() =>
      expect(mocks.syncConnector).toHaveBeenCalledWith(secondId, expect.anything()),
    );
    await browser.click(screen.getByRole("button", { name: "Disconnect Google" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect account",
      }),
    );
    await waitFor(() =>
      expect(mocks.deleteConnector).toHaveBeenCalledWith(secondId, expect.anything()),
    );
  });

  it("returns from actual Connected agents settings to the original Finance question", async () => {
    const target = "/finances/chat?question=question-a&message=message-a";
    const rootsBeforeSetup = document.body.children.length;
    const view = setup(
      `/settings?section=agent-connections&returnTo=${encodeURIComponent(target)}`,
    );
    const browser = userEvent.setup();
    const back = await screen
      .findByRole("link", { name: "Return to conversation" })
      .catch((originalError: unknown) => {
        // Failure-only fixed-scenario capture: never serialize arbitrary DOM, URL, error or mock data.
        const marker = "FINANCE_RETURN_LINK_FAILURE_V1";
        const minimal = (captureStatus: "unavailable" | "envelope-limit") => ({
          schemaVersion: 1,
          sourceInputHead: "d31ea7bd224b5c7c863311a1a6b25e3ddfd2cca4",
          sourceInputBase: "148c43cb0b340ad2dc84411e942f22feefc8cca0",
          captureStatus,
        });
        try {
          const classify = (value: unknown, allowed: readonly string[]) =>
            typeof value === "string" && allowed.includes(value) ? value : "other";
          const count = (value: number) => Math.min(Math.max(value, 0), 100_000);
          const returnLabel = (element: Element) => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
            let node = walker.nextNode();
            let text = "";
            let visited = 0;
            while (node && visited < 8 && text.length <= 80) {
              if (node.nodeType === Node.TEXT_NODE) {
                text += (node.nodeValue ?? "").slice(0, 81 - text.length);
              }
              visited += 1;
              node = walker.nextNode();
            }
            return node === null && text.length <= 80 && text.trim() === "Return to conversation";
          };
          const hiddenHint = (element: Element) => {
            let node: Element | null = element;
            let visited = 0;
            while (node && visited < 32) {
              if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") {
                return { hiddenAncestorHint: true, ancestorScanTruncated: false };
              }
              visited += 1;
              node = node.parentElement;
            }
            return { hiddenAncestorHint: false, ancestorScanTruncated: node !== null };
          };
          const childCount = (element: Element) => {
            let child = element.firstElementChild;
            let visited = 0;
            while (child && visited < 64) {
              visited += 1;
              child = child.nextElementSibling;
            }
            return { count: visited, truncated: child !== null };
          };
          const scan = (element: Element) => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
            const found: { main: Element | null; settings: Element | null; title: boolean } = {
              main: null,
              settings: null,
              title: false,
            };
            const links = [];
            let shells = 0;
            let panels = 0;
            let visited = 0;
            let node: Node | null = element;
            while (node && visited < 1_024) {
              if (node instanceof Element) {
                if (node.id === "main-content") found.main ??= node;
                if (node.id === "settings-page-title") found.title = true;
                if (node.classList.contains("app-shell")) shells += 1;
                if (node.classList.contains("settings-panel")) {
                  panels += 1;
                  found.settings ??= node;
                }
                if (node.tagName === "A" && links.length < 8 && returnLabel(node)) {
                  links.push({
                    hrefMatchesExpected: node.getAttribute("href") === target,
                    ...hiddenHint(node),
                  });
                }
              }
              visited += 1;
              node = walker.nextNode();
            }
            return { found, links, shells, panels, visited, truncated: node !== null };
          };
          const own = scan(view.container);
          const global = scan(document.body);
          const dom = (element: Element | null) => {
            if (!element) return { present: false, searchTruncated: own.truncated };
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
            const nodes = [];
            let current: Node | null = element;
            let visited = 0;
            while (current && visited < 48) {
              if (current instanceof Element) {
                const node = current;
                nodes.push({
                  tag: classify(node.tagName, [
                    "MAIN",
                    "SECTION",
                    "DIV",
                    "NAV",
                    "HEADER",
                    "H1",
                    "H2",
                    "H3",
                    "A",
                    "BUTTON",
                    "P",
                    "SPAN",
                    "FORM",
                    "INPUT",
                    "LABEL",
                    "UL",
                    "LI",
                    "ASIDE",
                  ]),
                  role: classify(node.getAttribute("role"), [
                    "main",
                    "region",
                    "navigation",
                    "heading",
                    "link",
                    "button",
                    "status",
                    "alert",
                  ]),
                  mainContent: node.id === "main-content",
                  settingsTitle: node.id === "settings-page-title",
                  settingsPanel: node.classList.contains("settings-panel"),
                  ...hiddenHint(node),
                  busy: node.getAttribute("aria-busy") === "true",
                  returnLabel: node.tagName === "A" && returnLabel(node),
                  returnHref: node.getAttribute("href") === target,
                  childElements: childCount(node),
                });
              }
              visited += 1;
              current = walker.nextNode();
            }
            return { present: true, nodes, visited, truncated: current !== null };
          };
          if (view.location.value.length > 4_096) throw new Error("Capture input limit");
          const actual = new URL(view.location.value, "https://diagnostic.invalid");
          const actualReturn = actual.searchParams.get("returnTo");
          const queryNames = [
            "me",
            "agent-connection-guide",
            "assistant-setup-status",
            "personal-os-setup-plan",
            "tokens",
            "oauth-clients",
            "connectors",
            "workspace-settings",
          ];
          const allQueries = view.queryClient.getQueryCache().getAll();
          const queries = allQueries
            .slice(0, 64)
            .filter(
              (query) =>
                typeof query.queryKey[0] === "string" && queryNames.includes(query.queryKey[0]),
            )
            .slice(0, 16)
            .map((query) => ({
              name: classify(query.queryKey[0], queryNames),
              status: classify(query.state.status, ["pending", "error", "success"]),
              fetchStatus: classify(query.state.fetchStatus, ["fetching", "paused", "idle"]),
              observers: count(query.getObserversCount()),
              hasData: query.state.data !== undefined,
              hasError: query.state.error !== null,
            }));
          const me = view.queryClient.getQueryData<User>(["me"]);
          const mockState = [
            ["getMe", mocks.getMe],
            ["getAgentConnectionGuide", mocks.getAgentConnectionGuide],
            ["getAssistantSetupStatus", mocks.getAssistantSetupStatus],
            ["listAccessTokens", mocks.listAccessTokens],
            ["listOAuthClients", mocks.listOAuthClients],
          ] as const;
          const snapshot = {
            ...minimal("envelope-limit"),
            captureStatus: "captured",
            sourceBinding:
              "Input tuple only; bind diagnostic successor through its hosted source receipt",
            failureKind: originalError instanceof Error ? "Error" : "non-Error",
            router: {
              pathname: classify(actual.pathname, [
                "/settings",
                "/finances/chat",
                "/login",
                "/today",
              ]),
              section: classify(actual.searchParams.get("section"), ["agent-connections"]),
              page: classify(actual.searchParams.get("page"), ["connections", "agent-connections"]),
              subpage: classify(actual.searchParams.get("subpage"), ["agent-connections"]),
              parameterCount: count(actual.searchParams.size),
              returnToPresent: actualReturn !== null,
              returnToMatchesExpected: actualReturn === target,
              unexpectedParameterPresent: [...actual.searchParams.keys()].some(
                (key) => !["section", "page", "subpage", "returnTo"].includes(key),
              ),
            },
            auth: {
              meQueryStatus: classify(view.queryClient.getQueryState(["me"])?.status, [
                "pending",
                "error",
                "success",
              ]),
              fixtureOwnerMatches: me?.id === user.id,
              hasUserData: me !== undefined,
            },
            mocks: mockState.map(([name, mock]) => ({
              name,
              callCount: count(mock.mock.calls.length),
              resultKinds: mock.mock.results
                .slice(-8)
                .map((result) => classify(result.type, ["return", "throw", "incomplete"])),
            })),
            queries,
            queryScanTruncated: allQueries.length > 64,
            mainDom: dom(own.found.main),
            settingsDom: dom(own.found.settings),
            settingsHeadingPresent: own.found.title,
            roots: {
              beforeSetup: count(rootsBeforeSetup),
              atFailure: childCount(document.body),
              currentContainerConnected: view.container.isConnected,
              currentContainerInBody: document.body.contains(view.container),
              shellsInCurrentContainer: own.shells,
              shellsInBody: global.shells,
              settingsPanelsInCurrentContainer: own.panels,
              settingsPanelsInBody: global.panels,
              ownScanVisited: own.visited,
              globalScanVisited: global.visited,
              ownScanTruncated: own.truncated,
              globalScanTruncated: global.truncated,
            },
            returnLinks: own.links,
            globalReturnLinkCount: global.links.length,
            limits: {
              domNodesEach: 48,
              rootScanNodesEach: 1_024,
              textTraversalNodesEach: 8,
              routerInputCharacters: 4_096,
              textCharactersEach: 80,
              ancestorsEach: 32,
              childrenEach: 64,
              outputBytes: 32 * 1024,
              queriesInspected: 64,
              queries: 16,
              mockResultsEach: 8,
            },
            omitted:
              "All raw text/attributes, URL keys/values, Error names/messages, query data/errors, mock arguments/results, environment and network. Hidden flags are hints, not accessibility proof; mock return kinds do not settle Promises.",
          };
          const serialized = JSON.stringify(snapshot);
          const output = `${marker} ${serialized}`;
          console.error(
            Buffer.byteLength(output, "utf8") <= 32 * 1024
              ? output
              : `${marker} ${JSON.stringify(minimal("envelope-limit"))}`,
          );
        } catch {
          try {
            console.error(`${marker} ${JSON.stringify(minimal("unavailable"))}`);
          } catch {
            // Even an unavailable stderr transport must preserve the original failure.
          }
        }
        throw originalError;
      });
    expect(back).toHaveAttribute("href", target);
    expect(await screen.findByDisplayValue("https://mcp.example.com/mcp")).toBeInTheDocument();
    await browser.click(back);
    await waitFor(() => expect(view.location.value).toBe(target));
  });

  it("creates and revokes a connected-agent token", async () => {
    setup("/settings?page=connections");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("link", { name: "Open Connected Agents" }));
    expect(await screen.findByDisplayValue("https://mcp.example.com/mcp")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Set up a local token" }));
    await browser.clear(screen.getByLabelText("Token name"));
    await browser.click(screen.getByRole("button", { name: "Create local token" }));
    expect(screen.getByLabelText("Token name")).toHaveAttribute("aria-invalid", "true");
    await browser.type(screen.getByLabelText("Token name"), "Codex morning");
    await browser.click(screen.getByRole("radio", { name: /Daily brief/ }));
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Daily brief/ })).toHaveAttribute(
        "data-state",
        "on",
      ),
    );
    await browser.click(screen.getByText(/Fine-tune permissions/));
    await browser.click(screen.getByLabelText("Read mail"));
    await browser.click(screen.getByRole("button", { name: "Create local token" }));
    await waitFor(() =>
      expect(mocks.createAccessToken).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Codex morning" }),
      ),
    );
    expect(await screen.findByText("pos_secret")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Dismiss token" }));
    await browser.click(screen.getByRole("button", { name: "Revoke Active agent" }));
    await browser.click(screen.getByRole("button", { name: "Revoke access" }));
    await waitFor(() =>
      expect(mocks.deleteAccessToken).toHaveBeenCalledWith(id, expect.anything()),
    );
  });

  it("updates profile, security, authorization, and logout", async () => {
    setup("/settings?page=connections&subpage=agent-connections");
    const browser = userEvent.setup();
    const settingsNavigation = within(
      await screen.findByRole("complementary", {
        name: "Account utility navigation",
      }),
    );
    await browser.click(settingsNavigation.getByRole("link", { name: "Profile" }));
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Updated");
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({
        displayName: expect.stringContaining("Updated"),
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(settingsNavigation.queryByRole("link", { name: "Appearance" })).not.toBeInTheDocument();
    await browser.click(settingsNavigation.getByRole("link", { name: "Security & Access" }));
    // Related rows write the canonical page, never a legacy `?section=` link (NOH-158).
    expect(screen.getByRole("link", { name: "Open Signed-In Devices" })).toHaveAttribute(
      "href",
      "/settings?page=security&subpage=sessions",
    );
    expect(screen.getByRole("link", { name: "Open Workspace Access" })).toHaveAttribute(
      "href",
      "/settings?page=security&subpage=workspace-access",
    );
    await browser.click(screen.getByRole("link", { name: "Open Signed-In Devices" }));
    await browser.click(
      screen.getAllByRole("button", { name: "Revoke session" })[0] as HTMLElement,
    );
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Revoke session",
      }),
    );
    await waitFor(() => expect(mocks.revokeSession).toHaveBeenCalled());
    await browser.click(settingsNavigation.getByRole("link", { name: "Connections" }));
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "Google" }));
    await waitFor(() => expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalled());
    let resolveLogout: (() => void) | undefined;
    mocks.logout.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveLogout = resolve;
        }),
    );
    await browser.click(settingsNavigation.getByRole("link", { name: "Security & Access" }));
    await browser.click(screen.getByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );
    await waitFor(() => expect(mocks.logout).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Log out" })).toBeDisabled();
    resolveLogout?.();
    await waitFor(() => expect(screen.getByRole("button", { name: "Log out" })).toBeEnabled());
  });

  it("defaults to a compact calendar view on small screens and preserves view navigation", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        matches: true,
        removeEventListener: vi.fn(),
      }),
    });
    const view = setup("/calendar");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Week" }));
    expect(await screen.findByRole("button", { name: "Calendar view: week" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
    view.unmount();
    mocks.listEvents.mockResolvedValue([event]);
    const singularView = setup("/calendar?view=day&date=2026-07-13");
    expect(await screen.findByRole("button", { name: /^1:00 PM Focus block/ })).toBeInTheDocument();
    singularView.unmount();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
    });
  }, 10_000);

  it("updates the calendar body and header when only the phone breakpoint changes", async () => {
    const original = window.matchMedia;
    const listeners = new Set<() => void>();
    const phone = {
      matches: false,
      addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
      removeEventListener: vi.fn((_type: string, listener: () => void) =>
        listeners.delete(listener),
      ),
    };
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => (query === "(max-width: 560px)" ? phone : original(query))),
    );
    try {
      const view = setup("/calendar");
      await screen.findByLabelText("Calendar week navigation");
      await act(async () => {
        phone.matches = true;
        for (const listener of listeners) listener();
      });
      expect(await screen.findByLabelText("Calendar day navigation")).toBeVisible();
      expect(screen.getByRole("button", { name: "Calendar view: day" })).toBeVisible();
      view.unmount();
      expect(listeners.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("follows the system appearance, whatever an account stored", async () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const media = {
      addEventListener: vi.fn((_type: string, callback: (event: MediaQueryListEvent) => void) => {
        listeners.add(callback);
      }),
      matches: false,
      removeEventListener: vi.fn(
        (_type: string, callback: (event: MediaQueryListEvent) => void) => {
          listeners.delete(callback);
        },
      ),
    };
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue(media));
    const view = setup("/settings?page=security");
    await screen.findByRole("complementary", { name: "Account utility navigation" });
    expect(document.documentElement).not.toHaveClass("dark");

    media.matches = true;
    for (const listener of listeners) listener(new Event("change") as MediaQueryListEvent);
    expect(document.documentElement).toHaveClass("dark");

    view.unmount();
    expect(media.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));

    // A theme stored by the retired picker no longer overrides the system.
    media.matches = false;
    mocks.getMe.mockResolvedValue({ ...user, theme: "dark" });
    const fixedView = setup("/settings?page=security");
    await screen.findByRole("complementary", { name: "Account utility navigation" });
    expect(document.documentElement).not.toHaveClass("dark");
    fixedView.unmount();
  });

  it("opens both global creation paths and groups repeated agent activity", async () => {
    mocks.listActivity.mockResolvedValue([
      {
        id: "1",
        action: "reminder.created",
        actorId: id,
        actorType: "agent",
        before: null,
        after: {},
        createdAt: now,
        entityId: id,
        entityType: "reminder",
        requestId: "batch-request",
      },
      {
        id: "2",
        action: "reminder.created",
        actorId: id,
        actorType: "agent",
        before: null,
        after: {},
        createdAt: now,
        entityId: secondId,
        entityType: "reminder",
        requestId: "batch-request",
      },
    ]);
    const view = setup();
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "up next" });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Tasks",
      }),
    );
    await browser.click(await screen.findByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await browser.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Capture a task" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    );
    await browser.type(
      await screen.findByRole("combobox", { name: "Search Calendar" }),
      "new event",
    );
    await browser.click(await screen.findByRole("option", { name: /New event/ }));
    expect(
      await screen.findByRole("heading", { name: "Shape a block of time" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    );
    const settingsSidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(within(settingsSidebar).getByRole("link", { name: "Activity Log" }));
    await browser.click(await screen.findByRole("button", { name: /^Reminder · created ·/ }));
    expect(await screen.findByText(/Agent · 2 changes/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Reminder · created");
    view.unmount();
  }, 10_000);

  it("reads, filters, and synchronizes the unified mailbox", async () => {
    mocks.listMailMessages.mockImplementation(async (threadId: string) =>
      threadId === secondMailThread.id
        ? []
        : [
            {
              attachments: [
                {
                  contentType: "application/pdf",
                  filename: "brief.pdf",
                  id: "attachment",
                  size: 42,
                },
              ],
              bodyText: "Hello there. This is the full message.",
              cc: [],
              from: mailThread.from,
              id: "message-1",
              receivedAt: now,
              threadId: mailThread.id,
              to: mailThread.to,
            },
          ],
    );
    const view = setup("/mail");
    const browser = userEvent.setup();
    const filledStarMarkup = iconMarkup(StarIcon, "Filled");
    const topNavigation = await screen.findByRole("navigation", { name: "Top navigation" });
    expect(within(topNavigation).queryByRole("heading")).not.toBeInTheDocument();
    expect(
      within(topNavigation).queryByRole("button", { name: /compose|send/i }),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Compose a message" })).toBeInTheDocument();
    const conversationList = await screen.findByRole("region", { name: "Conversations" });
    expect(within(topNavigation).getByLabelText("Search Mail")).toBeInTheDocument();
    expect(within(conversationList).queryByLabelText("Search Mail")).not.toBeInTheDocument();
    const mailSidebar = screen.getByRole("complementary", { name: "Mail Sidebar" });
    expect(mailSidebar).toHaveAttribute("data-state", "expanded");
    expect(within(topNavigation).queryByRole("button", { name: "Toggle Sidebar" })).toBeNull();
    const navigationResize = screen.getByRole("separator", { name: "Collapse or show sidebar" });
    navigationResize.focus();
    await browser.keyboard("{Home}");
    expect(mailSidebar).toHaveAttribute("data-state", "collapsed");
    expect(navigationResize).toHaveAttribute("aria-valuenow", "48");
    await browser.keyboard("{ArrowRight}");
    expect(mailSidebar).toHaveAttribute("data-state", "expanded");
    expect(within(mailSidebar).getByRole("link", { name: /^Inbox/ })).toBeInTheDocument();
    expect(within(mailSidebar).getByRole("link", { name: "Unread" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize conversation list" })).toBeInTheDocument();
    expect(screen.queryByText("Unified mail · synced every five minutes")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Mail controls" })).not.toBeInTheDocument();
    expect(
      within(topNavigation).getByRole("button", { name: "Message list layout" }),
    ).toBeInTheDocument();
    const firstThread = await screen.findByRole("button", { name: /Project update/ });
    expect(firstThread.querySelector('[data-slot="avatar"]')).not.toBeNull();
    await browser.click(await screen.findByRole("button", { name: /Project update/ }));
    const mailControls = screen.getByRole("navigation", { name: "Mail controls" });
    expect(within(mailControls).getByText("2 conversations")).toBeInTheDocument();
    const conversationActions = mailControls.querySelector(
      ".mail-secondary-nav__conversation-actions",
    );
    expect(conversationActions).toHaveAttribute("data-visible", "true");
    const reader = screen.getByRole("region", { name: "Message reader" });
    expect(mailControls).toHaveAttribute("data-slot", "workspace-secondary-app-bar");
    expect(within(mailControls).getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(within(reader).queryByRole("navigation", { name: "Conversation actions" })).toBeNull();
    expect(
      within(mailControls).getByRole("button", { name: "Back to conversations" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Hello Example User. This is the full message."),
    ).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Attachments" })).toHaveTextContent("brief.pdf");
    const messageToggles = within(reader).getAllByRole("button", {
      name: /Collapse message from/,
    });
    const firstMessageToggle = messageToggles.at(0);
    expect(firstMessageToggle).toBeDefined();
    if (!firstMessageToggle) throw new Error("Expected an expanded Mail message");
    expect(firstMessageToggle).toHaveAttribute("aria-expanded", "true");
    await browser.click(firstMessageToggle);
    expect(firstMessageToggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText("Hello Example User. This is the full message."),
    ).not.toBeInTheDocument();
    await browser.click(firstMessageToggle);
    expect(await screen.findByText("Hello Example User. This is the full message.")).toBeVisible();
    expect(within(reader).queryByText("From")).not.toBeInTheDocument();
    expect(within(reader).queryByText("Date")).not.toBeInTheDocument();
    const senderContacts = within(reader).getAllByLabelText(/Contact details for/);
    const firstSenderContact = senderContacts.at(0);
    expect(firstSenderContact).toBeDefined();
    if (!firstSenderContact) throw new Error("Expected a sender contact trigger");
    await browser.hover(firstSenderContact);
    expect(await screen.findByText(mailThread.from.address)).toBeVisible();
    expect(within(firstThread).getByLabelText("Starred").innerHTML).toBe(filledStarMarkup);
    expect(screen.getByText("2 messages")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Mark conversation read" }));
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, { unread: false }),
    );
    const unstarButton = screen.getByRole("button", { name: "Unstar conversation" });
    expect(unstarButton.querySelector("svg")?.innerHTML).toBe(filledStarMarkup);
    await browser.click(unstarButton);
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, { starred: false }),
    );
    await browser.click(screen.getByRole("button", { name: "Archive conversation" }));
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, { mailboxIds: [] }),
    );
    await browser.click(screen.getByRole("button", { name: "Snooze conversation until tomorrow" }));
    await waitFor(() =>
      expect(mocks.snoozeMailThread).toHaveBeenCalledWith(mailThread.id, expect.any(String)),
    );
    expect(screen.getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: /No body/ }));
    expect(
      await screen.findByText("This message has no plain-text body.", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
    const mailSearch = screen.getByLabelText("Search Mail");
    await browser.click(mailSearch);
    await screen.findByRole("listbox", { name: "Search Mail results" });
    fireEvent.change(screen.getByRole("combobox", { name: "Search Mail" }), {
      target: { value: "Project" },
    });
    expect(screen.getByRole("combobox", { name: "Search Mail" })).toHaveValue("Project");
    await waitFor(() =>
      expect(mocks.searchWorkspace).toHaveBeenCalledWith(
        "mail",
        expect.objectContaining({ q: "Project" }),
        expect.any(AbortSignal),
      ),
    );
    await browser.keyboard("{Escape}");
    await browser.click(
      within(screen.getByRole("navigation", { name: "Mailboxes" })).getByRole("link", {
        name: "Unread",
      }),
    );
    await waitFor(() =>
      expect(mocks.listMailThreads).toHaveBeenCalledWith(expect.objectContaining({ unread: true })),
    );
    await browser.click(
      within(topNavigation).getByRole("button", { name: "1 of 1 mail accounts" }),
    );
    expect(await screen.findByRole("switch", { name: "Hide Google" })).toBeDisabled();
    const syncControl = screen.getByRole("button", { name: "Sync all mail accounts" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await browser.hover(syncControl);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/Last synced|Not synced yet/);
    await browser.unhover(syncControl);
    await browser.click(screen.getByRole("button", { name: "Sync all mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalledWith(secondId));
    view.unmount();
  }, 10_000);

  it("keeps uncertain delivery visible and human-reconciled in Drafts", async () => {
    const draft = {
      accountId: secondId,
      body: "Private draft body",
      cc: [],
      createdAt: now,
      id,
      reconciliationState: "sent_mail_review_required" as const,
      sendClaimedAt: now,
      sendStatus: "reconcile" as const,
      sentAt: null,
      subject: "Quarterly reply",
      threadId: null,
      to: [{ address: "to@example.com", name: null }],
      updatedAt: now,
    };
    mocks.listMailDrafts.mockResolvedValue([draft]);
    mocks.reconcileMailDraft.mockResolvedValue({ ...draft, sendStatus: "sent", sentAt: now });
    setup("/mail?view=drafts");
    const browser = userEvent.setup();

    expect(await screen.findByText("Quarterly reply")).toBeInTheDocument();
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Mark sent" }));
    await waitFor(() =>
      expect(mocks.reconcileMailDraft).toHaveBeenCalledWith(id, { outcome: "sent" }),
    );
  });

  it("moves a conversation to the account trash", async () => {
    const trash = {
      ...mailbox,
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Trash",
      role: "trash" as const,
    };
    mocks.listMailboxes.mockResolvedValue([mailbox, trash]);
    setup("/mail");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /Project update/ }));
    screen.getByRole("button", { name: "More conversation actions" }).focus();
    await browser.keyboard("{Enter}");
    await browser.click(await screen.findByRole("menuitem", { name: "Delete conversation" }));
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, {
        mailboxIds: [trash.id],
      }),
    );
  });

  it("filters the unified inbox from the standard account filter", async () => {
    const iCloudAccountId = "88888888-8888-4888-8888-888888888880";
    const unnamedAccountId = "88888888-8888-4888-8888-888888888890";
    mocks.listConnectors.mockResolvedValue([
      ...(await mocks.listConnectors()),
      {
        calendarEnabled: false,
        email: "icloud@example.com",
        health: {
          message: "iCloud authorization is no longer valid. Reconnect to resume syncing.",
          nextSyncAt: null,
          recovery: "reconnect",
          state: "reconnect",
        },
        id: iCloudAccountId,
        label: "",
        lastSyncedAt: null,
        mailEnabled: true,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
      {
        calendarEnabled: false,
        email: null,
        id: unnamedAccountId,
        label: "",
        lastSyncedAt: null,
        mailEnabled: true,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    mocks.listMailboxes.mockResolvedValue([
      mailbox,
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888881",
        name: "CATEGORY_PERSONAL",
        role: "archive",
        unreadCount: 2,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888882",
        name: "CATEGORY_PROMOTIONS",
        role: "custom",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888883",
        name: "project_alpha",
        role: "custom",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888884",
        name: "team_alpha",
        role: "custom",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888885",
        name: "Outbound",
        role: "sent",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888886",
        name: "Working copies",
        role: "drafts",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888887",
        name: "Stored",
        role: "archive",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888888",
        name: "Junk",
        role: "spam",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888889",
        name: "Deleted",
        role: "trash",
        unreadCount: 0,
      },
      {
        ...mailbox,
        accountId: iCloudAccountId,
        id: "99999999-9999-4999-8999-999999999991",
        name: "Reference",
        provider: "icloud",
        role: "custom",
        unreadCount: 0,
      },
    ]);
    mocks.listMailThreads.mockResolvedValue([
      mailThread,
      secondMailThread,
      {
        ...mailThread,
        accountId: iCloudAccountId,
        from: { address: "apple@example.com", name: "Apple sender" },
        id: "99999999-9999-4999-8999-999999999992",
        provider: "icloud",
        subject: "iCloud note",
        to: [],
      },
    ]);
    const view = setup("/mail");
    const browser = userEvent.setup();

    expect(screen.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    await browser.click(await screen.findByRole("button", { name: "Snooze for 15 minutes" }));
    const densityTrigger = await screen.findByRole("button", { name: "Message list layout" });
    densityTrigger.focus();
    await browser.keyboard("{Enter}");
    await browser.click(await screen.findByRole("menuitemradio", { name: "Compact" }));
    await waitFor(() =>
      expect(mocks.updateWorkspaceSettings).toHaveBeenCalledWith(
        "mail",
        expect.objectContaining({ preferences: { mailListDensity: "compact" } }),
      ),
    );
    expect(screen.getByRole("button", { name: /Project update/ })).toHaveAttribute(
      "data-density",
      "compact",
    );

    const accountControl = await screen.findByRole("button", {
      name: "3 of 3 mail accounts, attention required",
    });
    expect(accountControl.querySelectorAll('[data-slot="avatar"]')).toHaveLength(0);
    expect(accountControl).not.toHaveTextContent("Needs attention");
    expect(accountControl.querySelector(".account-selection-trigger__warning")).toBeNull();
    await browser.click(accountControl);
    expect(await screen.findByText("Mail accounts")).toBeInTheDocument();
    expect(screen.getByLabelText("iCloud account needs attention")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reconnect 1 account" })).toHaveAttribute(
      "href",
      "/settings?page=connections",
    );
    await browser.click(screen.getByRole("switch", { name: "Hide icloud@example.com" }));
    expect(view.location.value).toContain(`account=${secondId}`);
    expect(view.location.value).toContain(`account=${unnamedAccountId}`);
    expect(view.location.value).not.toContain(iCloudAccountId);
    await waitFor(() =>
      expect(mocks.listMailThreads).toHaveBeenCalledWith(
        expect.objectContaining({ accountIds: [secondId, unnamedAccountId] }),
      ),
    );
    const unifiedInbox = screen.getByRole("navigation", { name: "Mailboxes" });
    await browser.click(within(unifiedInbox).getByRole("link", { name: "Unread" }));
    expect(view.location.value).toContain("unread=1");
    expect(view.location.value).toContain(`account=${secondId}`);
  });
});
