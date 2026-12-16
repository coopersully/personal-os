// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { readFileSync } from "node:fs";
import { getDefaultWorkspacePreferences } from "@personal-os/domain";
import { act, createEvent, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { overlapOrbitPoint, overlapPinOffset } from "./app.js";
import {
  allDayEvent,
  calendar,
  capacity,
  completedReminder,
  dragDataTransfer,
  dragLeaveCalendarEvent,
  dragOverCalendarEvent,
  dropCalendarEvent,
  event,
  googleCalendar,
  id,
  mocks,
  now,
  nullColorCalendar,
  overdueReminder,
  reminder,
  secondId,
  setup,
  task,
  thirdId,
  user,
} from "./app.test-support.js";

describe("Personal OS web app", () => {
  it("keeps the notification host available before signing in", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    setup();
    await screen.findByRole("heading", { name: "Login" });
    expect(screen.getByRole("region", { name: /notifications/i })).toBeInTheDocument();
  });

  it("keeps Today useful through no-event, overloaded, and task-only states", async () => {
    const browser = userEvent.setup();
    const overdueTask = {
      ...task,
      dueAt: "2026-07-13T11:00:00.000Z",
      id: "55555555-5555-4555-8555-555555555555",
      status: "next" as const,
    };
    const scheduledTask = {
      ...task,
      dueAt: null,
      id: "66666666-6666-4666-8666-666666666666",
      scheduledAt: "2026-07-13T14:00:00.000Z",
      status: "scheduled" as const,
      title: "Reserved today",
    };
    const suggestedTask = {
      ...task,
      dueAt: null,
      id: "88888888-8888-4888-8888-888888888889",
      title: "Suggested follow-up",
    };
    const futureTask = {
      ...task,
      dueAt: "2026-07-14T16:00:00.000Z",
      id: "99999999-9999-4999-8999-999999999999",
      title: "Future task",
    };
    const completedTask = {
      ...task,
      completedAt: now,
      id: "77777777-7777-4777-8777-777777777777",
      status: "completed" as const,
    };
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 0, overcommitted: true },
      completedTasks: [completedTask],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [overdueReminder],
      recommendedTasks: [
        {
          capacity: "does_not_fit" as const,
          task: overdueTask,
          urgency: "overdue" as const,
        },
        {
          capacity: "fits_remaining_time" as const,
          task,
          urgency: "due_today" as const,
        },
        {
          capacity: "needs_estimate" as const,
          task: scheduledTask,
          urgency: "next" as const,
        },
      ],
      tasks: [overdueTask, task, scheduledTask, suggestedTask, futureTask],
      timeZone: "UTC",
      today: [
        { ...reminder, id: "a1111111-1111-4111-8111-111111111111", title: "Today one" },
        { ...reminder, id: "a2222222-2222-4222-8222-222222222222", title: "Today two" },
        { ...reminder, id: "a3333333-3333-4333-8333-333333333333", title: "Today three" },
      ],
      tomorrow: [],
    });
    mocks.listReminders.mockResolvedValue({ items: [], nextCursor: null });
    const view = setup();
    const scheduledTaskButton = await screen.findByRole("button", {
      name: "Open task Reserved today",
    });
    expect(scheduledTaskButton).toBeVisible();
    expect(screen.getByRole("heading", { name: "schedule" })).toBeInTheDocument();
    expect(screen.getByText("1 total event, 1 left today")).toBeVisible();
    expect(
      screen.getByText("1 total event, 1 left today").closest('[data-slot="card"]'),
    ).toBeVisible();
    expect(screen.queryByText("The day is open")).not.toBeInTheDocument();
    await browser.click(scheduledTaskButton);
    const scheduledTaskDialog = await screen.findByRole("dialog", { name: "Refine task" });
    await browser.click(within(scheduledTaskDialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Next commitment")).not.toBeInTheDocument();
    expect(screen.queryByText("Later today")).not.toBeInTheDocument();
    expect(screen.queryByText("Decision queue")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "up next" })).toBeInTheDocument();
    const todayQueue = screen.getByRole("complementary", { name: "up next" });
    expect(within(todayQueue).getByRole("button", { name: "Commitment type" })).toBeVisible();
    expect(within(todayQueue).queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    const commitmentList = within(todayQueue).getByRole("list", { name: "Commitments" });
    expect(within(commitmentList).getAllByRole("listitem")[0]).toHaveTextContent("Draft brief");
    expect(within(commitmentList).getAllByRole("listitem")[0]).toHaveTextContent(/due/i);
    expect(within(todayQueue).getByText("1–6 of 7")).toBeVisible();
    expect(within(todayQueue).queryByText("Suggested follow-up")).not.toBeInTheDocument();
    expect(within(todayQueue).queryByText("Future task")).not.toBeInTheDocument();
    expect(within(todayQueue).queryByText("Ready next")).not.toBeInTheDocument();
    expect(
      within(todayQueue)
        .getAllByText("High priority")
        .every((element) => element.classList.contains("sr-only")),
    ).toBe(true);
    expect(within(todayQueue).queryByText("Time reserved")).not.toBeInTheDocument();
    await browser.click(within(todayQueue).getByRole("link", { name: "Go to next page" }));
    expect(within(todayQueue).getByText("7–7 of 7")).toBeVisible();
    await browser.click(within(todayQueue).getByRole("button", { name: "Commitment type" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "tasks" }));
    expect(within(todayQueue).getByText("1–3 of 3")).toBeVisible();
    expect(within(todayQueue).queryByText("Overdue reminder")).not.toBeInTheDocument();
    await browser.click(within(todayQueue).getByRole("button", { name: "Commitment type" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "reminders" }));
    expect(within(todayQueue).getByText("1–4 of 4")).toBeVisible();
    expect(within(todayQueue).getByText("Overdue reminder")).toBeVisible();
    await browser.click(within(todayQueue).getByRole("button", { name: "Commitment type" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "tasks and reminders" }));
    mocks.listTasks.mockResolvedValue({ items: [futureTask], nextCursor: null });
    mocks.listReminders.mockResolvedValue({
      items: [
        {
          ...reminder,
          id: "future-reminder",
          title: "Future reminder",
          dueAt: "2026-07-14T16:00:00.000Z",
        },
      ],
      nextCursor: null,
    });
    await browser.click(
      within(todayQueue).getByRole("button", { name: "Commitment date range: today" }),
    );
    await browser.click(screen.getByRole("radio", { name: "This week" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await within(todayQueue).findByText("Future task")).toBeVisible();
    expect(await within(todayQueue).findByText("Future reminder")).toBeVisible();
    await browser.click(
      within(todayQueue).getByRole("button", { name: "Commitment date range: this week" }),
    );
    await browser.click(screen.getByRole("radio", { name: /^Today$/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(within(todayQueue).queryByText("Future task")).not.toBeInTheDocument();
    await browser.click(
      within(todayQueue).getAllByRole("button", { name: "Open Draft brief" })[0] as HTMLElement,
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("Done today")).not.toBeInTheDocument();
    expect(screen.queryByText("Completed tasks")).not.toBeInTheDocument();
    view.unmount();
  });

  it("does not fetch completed history on Today", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(mocks.listReminders).not.toHaveBeenCalledWith({ completed: true, limit: 100 });
  });

  it("directly manipulates reminders and events from today", async () => {
    const view = setup();
    const browser = userEvent.setup();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    expect(screen.getByText("Test reminder")).toBeInTheDocument();
    const allDayStrip = screen.getByRole("region", { name: "All-day occasions" });
    const todaySchedule = screen.getByRole("region", { name: "Today's calendar" });
    expect(
      within(todaySchedule).getByText("3 total events, 2 left today, 1 ongoing"),
    ).toBeVisible();
    expect(todaySchedule).toContainElement(allDayStrip);
    expect(
      within(todaySchedule)
        .getByRole("heading", { name: "schedule" })
        .compareDocumentPosition(allDayStrip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(allDayStrip).queryByText("All day", { selector: "p" })).not.toBeInTheDocument();
    expect(within(allDayStrip).getByRole("button", { name: /All day Quiet day/ })).toBeVisible();
    expect(within(allDayStrip).getByRole("list")).toBeVisible();
    expect(within(allDayStrip).getByText("Jul 13 · All day")).toBeVisible();
    expect(within(allDayStrip).queryByText("Starts Jul 13")).not.toBeInTheDocument();
    expect(within(allDayStrip).queryByText("Ends Jul 13")).not.toBeInTheDocument();
    expect(within(allDayStrip).queryByText("12:00 AM–12:00 AM")).not.toBeInTheDocument();
    expect(allDayStrip.querySelector('[data-slot="event-card"]')).not.toBeInTheDocument();
    const todayTimeline = todaySchedule.querySelector(".today-calendar-grid") as HTMLElement;
    expect(todayTimeline).toBeVisible();
    expect(todayTimeline.querySelector(".calendar-time-axis")).toBeVisible();
    expect(todayTimeline.querySelectorAll(".calendar-timeline-event")).toHaveLength(3);
    expect(within(todaySchedule).getByText("12 PM")).toBeVisible();
    expect(within(todaySchedule).getByText("1 PM")).toBeVisible();
    expect(
      within(todaySchedule).getByRole("timer", { name: "Current time 12:00 PM" }),
    ).toBeVisible();
    expect(todayTimeline).toHaveStyle({ height: "96px" });
    await browser.click(screen.getByRole("button", { name: "Collapse schedule" }));
    expect(todaySchedule.querySelector(".today-calendar-grid")).not.toBeInTheDocument();
    expect(todaySchedule.querySelector(".today-schedule-preview time")).toBeVisible();
    expect(todaySchedule.querySelector(".today-schedule-preview strong")).toBeVisible();
    expect(within(todaySchedule).getByRole("button", { name: /All day Quiet day/ })).toBeVisible();
    await browser.click(screen.getByRole("button", { name: "Expand schedule" }));
    await browser.click(screen.getByRole("button", { name: /All day Quiet day/ }));
    expect(await screen.findByRole("heading", { name: "Quiet day" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await browser.type(screen.getByLabelText("What needs attention?"), "A new reminder");
    expect(screen.getByLabelText("Deadline")).toHaveValue("");
    screen.getByLabelText("Notes").remove();
    await browser.click(screen.getByRole("button", { name: "Create reminder" }));
    await waitFor(() =>
      expect(mocks.createReminder).toHaveBeenCalledWith(
        expect.objectContaining({ dueAt: null, title: "A new reminder" }),
      ),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await browser.click(screen.getByRole("button", { name: "Open Test reminder" }));
    await browser.clear(screen.getByLabelText("What needs attention?"));
    await browser.type(screen.getByLabelText("What needs attention?"), "Refined reminder");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.updateReminder).toHaveBeenCalled());
    await browser.click(screen.getByRole("checkbox", { name: "Complete Test reminder" }));
    await waitFor(() =>
      expect(mocks.completeReminder).toHaveBeenCalledWith(id, true, reminder.updatedAt),
    );
    await browser.click(screen.getByRole("button", { name: "Test reminder options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    await waitFor(() => expect(mocks.trashReminder).toHaveBeenCalledWith(id, reminder.updatedAt));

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
    await browser.type(screen.getByLabelText("Event"), "New event");
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Create event" }),
    );
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: "New event", calendarId: id }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Today at a Glance",
      }),
    );

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.queryByRole("checkbox", { name: "Reopen Finished reminder" }),
    ).not.toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: /Focus block/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(await screen.findByRole("heading", { name: "Focus block" })).toBeInTheDocument();
    expect(view.location.value).toContain("/calendar?");
    expect(view.location.value).toContain("view=week");
    await browser.click(screen.getByRole("button", { name: "Edit Event" }));
    await browser.clear(screen.getByLabelText("Event"));
    await browser.type(screen.getByLabelText("Event"), "Refined focus");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.updateEvent).toHaveBeenCalled());
    // The confirmed edit returns to the occurrence's date in the same view, with it selected.
    await waitFor(() => expect(view.location.value).toMatch(/date=\d{4}-\d{2}-\d{2}/));
    expect(view.location.value).toContain("view=week");
    expect(await screen.findByRole("heading", { name: "Focus block" })).toBeInTheDocument();

    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
    fireEvent(window, new Event("offline"));
    expect(await screen.findByText(/Offline/)).toBeInTheDocument();
    fireEvent(window, new Event("online"));
  }, 30_000);

  it("offers useful meeting actions from the Today event menu", async () => {
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [
        {
          ...event,
          conferenceUrl: "https://meet.google.com/abc-defg-hij",
          endsAt: "2026-07-13T13:00:00.000Z",
          id: "77777777-7777-4777-8777-777777777777",
          startsAt: "2026-07-13T11:00:00.000Z",
          title: "Engineering Meeting",
        },
      ],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [],
      tomorrow: [],
    });

    setup();
    const browser = userEvent.setup();

    await browser.click(await screen.findByRole("button", { name: /Engineering Meeting/ }));
    expect(screen.getByRole("menuitem", { name: "View Event in Calendar" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Get Directions" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Join Meeting" })).toHaveAttribute(
      "href",
      "https://meet.google.com/abc-defg-hij",
    );
    expect(screen.queryByText("In progress")).not.toBeInTheDocument();
  });

  it("offers the same concise join action for supported and generic meeting links", async () => {
    const meeting = (id: string, conferenceUrl: string, title: string) => ({
      ...event,
      conferenceUrl,
      endsAt: "2026-07-13T13:00:00.000Z",
      id,
      startsAt: "2026-07-13T11:00:00.000Z",
      title,
    });
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [
        meeting("77777777-7777-4777-8777-777777777777", "https://teams.live.com/meet/123", "Teams"),
        meeting("88888888-8888-4888-8888-888888888888", "https://sub.zoom.us/j/123", "Zoom"),
        meeting("99999999-9999-4999-8999-999999999999", "https://meetings.webex.com/123", "Webex"),
        meeting("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "https://video.example.com/123", "Other"),
      ],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [],
      tomorrow: [],
    });

    setup();
    const browser = userEvent.setup();

    for (const title of ["Teams", "Zoom", "Webex", "Other"]) {
      await browser.click(await screen.findByRole("button", { name: new RegExp(title) }));
      expect(screen.getByRole("menuitem", { name: "Join Meeting" })).toBeVisible();
      await browser.keyboard("{Escape}");
    }
  });

  it("toggles calendar visibility and recovers when the provider rejects it", async () => {
    let resolveVisibility: (value: typeof googleCalendar) => void = () => undefined;
    mocks.setCalendarSelected.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveVisibility = resolve;
      }),
    );
    const view = setup("/calendar");
    const browser = userEvent.setup();
    await screen.findByText("Focus block");
    const accountToggle = screen.getByRole("button", { name: /2 of 3 calendars/ });
    expect(accountToggle.querySelectorAll('[data-slot="avatar"]')).toHaveLength(0);
    expect(accountToggle).toHaveAttribute("aria-haspopup", "dialog");
    await browser.click(accountToggle);
    const googleToggle = screen.getByRole("switch", { name: /Readonly Google/ });
    const cancelQueries = vi
      .spyOn(view.queryClient, "cancelQueries")
      .mockRejectedValueOnce(new Error("Calendar cache unavailable"));
    await browser.click(googleToggle);
    expect(
      await screen.findByText("Couldn’t change calendar visibility. Try again."),
    ).toBeInTheDocument();
    expect(mocks.setCalendarSelected).not.toHaveBeenCalled();
    cancelQueries.mockRestore();
    await browser.click(googleToggle);
    expect(googleToggle).toBeDisabled();
    expect(screen.getAllByText("3 of 3 calendars")).not.toHaveLength(0);
    resolveVisibility({ ...googleCalendar, isSelected: true });
    await waitFor(() => expect(mocks.setCalendarSelected).toHaveBeenCalledWith(secondId, true));

    mocks.setCalendarSelected.mockRejectedValueOnce(new Error("Visibility update failed"));
    await browser.click(screen.getByRole("switch", { name: /Personal/ }));
    expect(
      await screen.findByText("Couldn’t change calendar visibility. Try again."),
    ).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Personal/ })).toBeChecked();
    view.unmount();

    mocks.listCalendars.mockResolvedValue([]);
    const emptyView = setup("/calendar");
    await screen.findByRole("button", { name: "Calendar view: week" });
    expect(await screen.findByRole("button", { name: /^0 of 0 calendars/ })).toBeInTheDocument();
    emptyView.unmount();
    mocks.listCalendars.mockResolvedValue([
      { ...googleCalendar, accountId: secondId },
      { ...calendar, accountId: "local-account" },
    ]);
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: true,
        email: "connected@example.com",
        id: secondId,
        label: "Connected",
        lastSyncedAt: null,
        mailEnabled: false,
        provider: "google",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    const localView = setup("/calendar");
    const accountBrowser = userEvent.setup();
    await accountBrowser.click(await screen.findByRole("button", { name: /of 2 calendars$/ }));
    const orderedCalendars = screen.getAllByRole("switch");
    expect(orderedCalendars[0]).toHaveAccessibleName("Personal");
    expect(orderedCalendars[1]).toHaveAccessibleName("Readonly Google");
    localView.unmount();

    mocks.listCalendars.mockResolvedValue([
      { ...googleCalendar, accountId: "missing-connected-account" },
    ]);
    mocks.listConnectors.mockResolvedValue([]);
    const connectedView = setup("/calendar");
    await accountBrowser.click(await screen.findByRole("button", { name: /of 1 calendars$/ }));
    expect(screen.getByRole("switch", { name: "Readonly Google" })).toBeInTheDocument();
    connectedView.unmount();

    mocks.listCalendars.mockResolvedValue([
      { ...calendar, accountId: "icloud-account", provider: "icloud" },
    ]);
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: true,
        email: "person@icloud.com",
        id: "icloud-account",
        label: "person@icloud.com",
        lastSyncedAt: null,
        mailEnabled: false,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    const icloudView = setup("/calendar");
    await accountBrowser.click(await screen.findByRole("button", { name: /of 1 calendars$/ }));
    expect(screen.getByRole("switch", { name: "Personal" })).toBeInTheDocument();
    icloudView.unmount();
  }, 30_000);

  it("opens Calendar event details in the shared responsive dialog", async () => {
    const activeEvent = {
      ...event,
      blocks: [
        {
          calendarId: googleCalendar.id,
          eventId: secondId,
          mode: "busy" as const,
          provider: "google" as const,
        },
        {
          calendarId: nullColorCalendar.id,
          eventId: thirdId,
          mode: "details" as const,
          provider: "google" as const,
        },
      ],
      endsAt: "2026-07-13T12:30:00.000Z",
      startsAt: "2026-07-13T11:30:00.000Z",
    };
    mocks.listEvents.mockResolvedValue([activeEvent]);
    const view = setup("/calendar");
    const browser = userEvent.setup();

    const eventCard = await screen.findByRole("button", { name: /^11:30 AM Focus block/ });
    expect(eventCard.querySelector(".is-details-included")).toBeInTheDocument();
    expect(eventCard.querySelector(".is-shown-as-busy")).toBeInTheDocument();
    await browser.click(eventCard);

    const details = await screen.findByRole("dialog", { name: "Event details" });
    expect(details).toHaveAttribute("data-responsive-slot", "content");
    expect(details).toHaveAttribute("data-presentation", "dialog");
    expect(within(details).getByRole("heading", { name: "Focus block" })).toBeInTheDocument();
    expect(details.closest(".calendar-floating-nav")).not.toBeInTheDocument();
    expect(view.container.querySelector(".event-sheet-backdrop")).not.toBeInTheDocument();
    expect(screen.queryByText("Scheduled event")).not.toBeInTheDocument();
    expect(within(details).getByText("11:30 AM–12:30 PM")).toBeInTheDocument();
    expect(within(details).getByText("In progress · 30 min left")).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    expect(within(details).getByRole("heading", { name: "Shared With" })).toBeInTheDocument();
    expect(within(details).getByText("Details Included")).toBeInTheDocument();
    const fullyVisible = within(details).getByRole("list", {
      name: "Calendars with details included",
    });
    expect(within(fullyVisible).getByText("Selected Google")).toBeInTheDocument();
    expect(within(details).getByText("Shown as Busy")).toBeInTheDocument();
    const busyOnly = within(details).getByRole("list", { name: "Calendars shown as busy" });
    expect(within(busyOnly).getByText("Readonly Google")).toBeInTheDocument();
    expect(within(details).queryByText("Blocked on")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Event" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("renders rich event notes safely and confirms write-through deletion", async () => {
    // Preload the lazy Markdown module so cold Vite transforms do not consume the DOM wait budget.
    await import("./rich-event-notes.js");
    const richEvent = {
      ...event,
      notes:
        "## Agenda\n\n- Review **launch plan**\n- Open <a href=\"https://example.com/brief\">the brief</a>\n\n<script>alert('no')</script>",
    };
    mocks.listEvents.mockResolvedValue([richEvent]);
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [richEvent],
      next: richEvent,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [reminder, completedReminder],
      tomorrow: [],
    });
    const view = setup();
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /^1:00 PM Focus block/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(await screen.findByRole("heading", { name: "Agenda" })).toBeInTheDocument();
    expect(screen.getByText("launch plan")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /the brief/ })).toHaveAttribute(
      "href",
      "https://example.com/brief",
    );
    expect(view.container.querySelector("script")).not.toBeInTheDocument();
    expect(screen.getByText(/stored in nohmi/)).toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete this event everywhere?")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Keep Event" }));
    await browser.click(screen.getByRole("button", { name: "Delete" }));
    mocks.deleteEvent.mockRejectedValueOnce(new Error("Delete failed"));
    await browser.click(screen.getByRole("button", { name: "Delete Event" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could delete this event/),
    ).toBeInTheDocument();
    expect(mocks.deleteEvent).toHaveBeenCalledTimes(1);

    let resolveDelete: () => void = () => undefined;
    mocks.deleteEvent.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveDelete = resolve;
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Delete Event" }));
    expect(await screen.findByText("Deleting")).toBeInTheDocument();
    resolveDelete();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.deleteEvent).toHaveBeenCalledWith(id);
  });

  it("syncs calendars through details-included and shown-as-busy badges", async () => {
    const canonicalBlock = {
      calendarId: googleCalendar.id,
      eventId: "77777777-7777-4777-8777-777777777777",
      mode: "details" as const,
      provider: "google" as const,
      sourceEventId: id,
    };
    const block = {
      calendarId: nullColorCalendar.id,
      eventId: thirdId,
      mode: "busy" as const,
      provider: "google" as const,
      sourceEventId: secondId,
    };
    const duplicateBlock = {
      ...block,
      eventId: "99999999-9999-4999-8999-999999999998",
      sourceEventId: "99999999-9999-4999-8999-999999999999",
    };
    const linkedEvent = { ...event, blocks: [canonicalBlock, block, duplicateBlock] };
    mocks.listEvents.mockResolvedValue([linkedEvent]);
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [linkedEvent],
      next: linkedEvent,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [reminder, completedReminder],
      tomorrow: [],
    });
    mocks.createEventBlock.mockResolvedValue(linkedEvent);
    let duplicateUpdateAttempts = 0;
    mocks.updateEventBlock.mockImplementation(async (sourceEventId, blockId) => {
      if (sourceEventId === duplicateBlock.sourceEventId && duplicateUpdateAttempts++ === 0) {
        throw new Error("Second block update failed");
      }
      return {
        ...event,
        blocks: [
          {
            ...(blockId === block.eventId ? block : duplicateBlock),
            mode: "details" as const,
            sourceEventId,
          },
        ],
      };
    });
    let duplicateDeleteAttempts = 0;
    mocks.deleteEventBlock.mockImplementation(async (sourceEventId) => {
      if (sourceEventId === duplicateBlock.sourceEventId && duplicateDeleteAttempts++ === 0) {
        throw new Error("Second block delete failed");
      }
      return event;
    });
    const view = setup();
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /^1:00 PM Focus block/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    await screen.findByRole("dialog");
    expect(
      within(screen.getByRole("list", { name: "Calendars with details included" })).getByRole(
        "button",
        {
          name: "Add calendar to Details Included",
        },
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Calendars shown as busy" })).getByText(
        "Selected Google",
      ),
    ).toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: "Add calendar to Details Included" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    await waitFor(() =>
      expect(mocks.updateEventBlock).toHaveBeenCalledWith(secondId, thirdId, { mode: "details" }),
    );
    expect(mocks.updateEventBlock).toHaveBeenCalledWith(
      duplicateBlock.sourceEventId,
      duplicateBlock.eventId,
      { mode: "details" },
    );
    expect(
      await screen.findByText("Couldn’t change this event’s availability. Try again."),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Calendars shown as busy" })).getByText(
        "Selected Google",
      ),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add calendar to Details Included" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    await waitFor(() => expect(mocks.updateEventBlock).toHaveBeenCalledTimes(3));
    expect(
      mocks.updateEventBlock.mock.calls.filter(([sourceEventId]) => sourceEventId === secondId),
    ).toHaveLength(1);
    expect(screen.getAllByText("Selected Google")).toHaveLength(1);
    expect(
      within(screen.getByRole("list", { name: "Calendars with details included" })).getByText(
        "Readonly Google",
      ),
    ).toBeInTheDocument();
    await browser.click(
      screen.getByRole("button", { name: "Remove Selected Google from Details Included" }),
    );
    await waitFor(() => expect(mocks.deleteEventBlock).toHaveBeenCalledWith(secondId, thirdId));
    expect(mocks.deleteEventBlock).toHaveBeenCalledWith(
      duplicateBlock.sourceEventId,
      duplicateBlock.eventId,
    );
    expect(
      await screen.findByText("Couldn’t change this event’s availability. Try again."),
    ).toBeInTheDocument();
    await browser.click(
      screen.getByRole("button", { name: "Remove Selected Google from Details Included" }),
    );
    await waitFor(() => expect(mocks.deleteEventBlock).toHaveBeenCalledTimes(3));
    expect(
      mocks.deleteEventBlock.mock.calls.filter(([sourceEventId]) => sourceEventId === secondId),
    ).toHaveLength(1);
    expect(
      within(screen.getByRole("list", { name: "Calendars with details included" })).getByText(
        "Readonly Google",
      ),
    ).toBeInTheDocument();

    mocks.createEventBlock.mockRejectedValueOnce(new Error("Block failed"));
    await browser.click(screen.getByRole("button", { name: "Add calendar to Shown as Busy" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    expect(
      await screen.findByText("Couldn’t change this event’s availability. Try again."),
    ).toBeInTheDocument();
    mocks.createEventBlock.mockResolvedValue(linkedEvent);
    await browser.click(screen.getByRole("button", { name: "Add calendar to Shown as Busy" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    await waitFor(() =>
      expect(mocks.createEventBlock).toHaveBeenCalledWith(id, {
        calendarId: nullColorCalendar.id,
        mode: "busy",
      }),
    );
    view.unmount();

    mocks.listEvents.mockResolvedValue([
      linkedEvent,
      { ...allDayEvent, blocks: [block], id: "88888888-8888-4888-8888-888888888888" },
    ]);
    const calendarView = setup("/calendar");
    expect(await screen.findAllByLabelText("Blocks another calendar")).toHaveLength(2);
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    expect(await screen.findAllByLabelText("Blocks another calendar")).toHaveLength(2);
    calendarView.unmount();
  });

  it("keeps compact all-day events out of the day-number control geometry", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    expect(stylesheet).toContain(".week-day-header > div:first-child > button,");
    expect(stylesheet).not.toContain(".week-day-header button,");
    expect(stylesheet).toContain("background-position: 0 0, 0 24px, 0 12px;");
    expect(stylesheet).toContain("background-size: 100% 48px, 5px 48px, 9px 24px;");
  });

  it("renders a multi-day all-day event once across its week columns", async () => {
    const multiDay = {
      ...allDayEvent,
      endsAt: "2026-07-16T00:00:00.000Z",
      id: "66666666-6666-4666-8666-666666666666",
      title: "Retreat",
    };
    mocks.listEvents.mockResolvedValue([multiDay]);

    setup("/calendar?date=2026-07-13&view=week");

    const renderedEvents = await screen.findAllByRole("button", {
      name: "All day Retreat, Monday, July 13 through Wednesday, July 15",
    });
    expect(renderedEvents).toHaveLength(1);
    expect(renderedEvents[0]).toHaveClass("week-all-day-event");
    expect(renderedEvents[0]).toHaveStyle({ gridColumn: "2 / 5" });
  });

  it("keeps remote date-only all-day events on their provider dates", async () => {
    mocks.getMe.mockResolvedValue({ ...user, planningTimezone: "America/New_York" });
    mocks.listEvents.mockResolvedValue([
      {
        ...allDayEvent,
        calendarId: nullColorCalendar.id,
        endsAt: "2026-07-16T00:00:00.000Z",
        id: "88888888-8888-4888-8888-888888888887",
        provider: "google" as const,
        startsAt: "2026-07-13T00:00:00.000Z",
        title: "Provider date retreat",
      },
    ]);

    setup("/calendar?date=2026-07-13&view=week");

    expect(
      await screen.findByRole("button", {
        name: "All day Provider date retreat, Monday, July 13 through Wednesday, July 15",
      }),
    ).toHaveStyle({ gridColumn: "2 / 5" });
  });

  it("gives overlapping all-day events accessible targets in separate lanes", async () => {
    const first = { ...allDayEvent, title: "First all-day event" };
    const second = {
      ...allDayEvent,
      id: "77777777-7777-4777-8777-777777777777",
      title: "Second all-day event",
    };
    mocks.listEvents.mockResolvedValue([first, second]);

    const view = setup("/calendar?date=2026-07-13&view=week");
    await screen.findByRole("button", { name: /All day First all-day event/u });
    await screen.findByRole("button", { name: /All day Second all-day event/u });

    const layer = view.container.querySelector(".week-all-day-layer");
    expect(layer).toHaveStyle({ gridTemplateRows: "repeat(2, 28px)" });
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");
    expect(stylesheet).toMatch(/\.week-all-day-event\s*\{[^}]*height:\s*24px;/su);
  });

  it("collapses the all-day lane when the week has no all-day events", async () => {
    mocks.listEvents.mockResolvedValue([event]);

    const view = setup("/calendar?date=2026-07-13&view=week");
    await screen.findByRole("button", { name: "1:00 PM Focus block" });

    const layer = view.container.querySelector(".week-all-day-layer");
    expect(layer).toHaveClass("is-empty");
    expect((layer as HTMLElement).style.gridTemplateRows).toBe("0px");
    expect((layer as HTMLElement).style.paddingBottom).toBe("0px");
    expect(within(layer as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
  });

  it("divides overlapping timeline events side by side and keeps both accessible", async () => {
    mocks.listEvents.mockResolvedValue([
      event,
      {
        ...event,
        id: secondId,
        title: "Customer debrief",
        startsAt: "2026-07-13T13:30:00.000Z",
        endsAt: "2026-07-13T14:30:00.000Z",
      },
    ]);
    setup("/calendar?date=2026-07-13&view=week");
    const first = await screen.findByRole("button", { name: "1:00 PM Focus block" });
    const second = screen.getByRole("button", { name: "1:30 PM Customer debrief" });
    expect(first).toHaveStyle({
      "--calendar-event-left": "calc(0% + 3px)",
      "--calendar-event-width": "calc(50% - 6px)",
    });
    expect(second).toHaveStyle({
      "--calendar-event-left": "calc(50% + 3px)",
      "--calendar-event-width": "calc(50% - 6px)",
    });
    expect(screen.queryByRole("button", { name: /Spread.*overlapping/ })).not.toBeInTheDocument();
    await userEvent.setup().click(first);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("previews each overlapping Mac appointment without opening or moving it", async () => {
    vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
    const browser = userEvent.setup();
    mocks.listEvents.mockResolvedValue(
      Array.from({ length: 5 }, (_, index) => ({
        ...event,
        id: `event-${index}`,
        title: `Planning session ${index + 1}`,
      })),
    );
    const { container } = setup("/calendar?date=2026-07-13&view=week");
    const first = await screen.findByRole("button", { name: "1:00 PM Planning session 1" });
    const grid = container.querySelector<HTMLElement>(".week-calendar-grid");
    const dates = container.querySelector<HTMLElement>(".calendar-secondary-app-bar__week-grid");
    expect(grid?.style.gridTemplateColumns).toContain("minmax(131px, 1fr)");
    expect(dates?.style.gridTemplateColumns).toBe(grid?.style.gridTemplateColumns);
    expect(first).toHaveStyle({ "--calendar-event-width": "calc(20% - 2px)" });
    act(() => first.focus());
    const preview = await screen.findByRole("tooltip");
    expect(preview).toHaveTextContent("Planning session 1");
    expect(preview).toHaveTextContent("1:00 PM–2:00 PM");
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(first).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
    await browser.tab();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Planning session 2");
    await browser.keyboard("{Enter}");
    expect(await screen.findByRole("dialog")).toHaveTextContent("Planning session 2");
    await browser.keyboard("{Escape}");
    const second = screen.getByRole("button", { name: "1:00 PM Planning session 2" });
    await waitFor(() => expect(second).toHaveFocus());
    await browser.tab();
    expect(screen.getByRole("button", { name: "1:00 PM Planning session 3" })).toHaveFocus();
  });

  it("clamps overlap orbits inside the timeline at day boundaries", () => {
    const midnightPoint = overlapOrbitPoint(1, 3, true, {
      clusterEndMinute: 30,
      clusterStartMinute: 0,
      eventEndMinute: 30,
      eventStartMinute: 0,
    });
    const endOfDayPoint = overlapOrbitPoint(2, 3, true, {
      clusterEndMinute: 24 * 60,
      clusterStartMinute: 24 * 60 - 30,
      eventEndMinute: 24 * 60,
      eventStartMinute: 24 * 60 - 30,
    });
    const midnightPairPoint = overlapOrbitPoint(0, 2, false, {
      clusterEndMinute: 30,
      clusterStartMinute: 0,
      eventEndMinute: 30,
      eventStartMinute: 0,
    });
    const leadingEdgePoint = overlapOrbitPoint(0, 2, true, {
      clusterEndMinute: 90,
      clusterStartMinute: 60,
      eventEndMinute: 90,
      eventStartMinute: 60,
      horizontalInset: "start",
    });

    const leadingEdgeCompanion = overlapOrbitPoint(1, 2, true, {
      clusterEndMinute: 90,
      clusterStartMinute: 60,
      eventEndMinute: 90,
      eventStartMinute: 60,
      horizontalInset: "start",
    });

    expect(midnightPoint).toMatchObject({ rotation: -7, y: -2 });
    expect(endOfDayPoint).toMatchObject({ rotation: 7, y: -22 });
    expect(midnightPairPoint).toMatchObject({ rotation: -4, y: 0 });
    expect(leadingEdgePoint.x).toBe(0);
    expect(leadingEdgeCompanion.x).toBe(104);
    expect(overlapPinOffset(0, 30)).toBe(0);
    expect(overlapPinOffset(24 * 60 - 30, 24 * 60)).toBe(-15);
  });

  it("keeps empty states centered and borderless while quotes retain their treatment", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    expect(stylesheet).toMatch(
      /\.quote-card \{\s*background: transparent;\s*border: 1px dashed var\(--border\);/u,
    );
    expect(stylesheet).toMatch(
      /(?:^|\n)\[data-slot="empty"\] \{[^}]*background: transparent;[^}]*border: 0;/u,
    );
  });

  it("fits all seven month columns into a phone width instead of a 760px scroller", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    for (const selector of ["month-weekdays", "month-grid"])
      expect(stylesheet).toMatch(
        new RegExp(
          `\\.${selector} \\{[^}]*grid-template-columns: repeat\\(7, minmax\\(0, 1fr\\)\\);[^}]*min-width: 0;`,
          "u",
        ),
      );
    expect(stylesheet).not.toContain("min-width: 760px;");
  });

  it("gives the desktop shell one fixed viewport and one content scroller", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    expect(stylesheet).toMatch(
      /\.desktop body \{[^}]*background: var\(--app-shell-background\);[^}]*overflow: hidden;[^}]*padding: 0;/u,
    );
    expect(stylesheet).toMatch(/\.desktop \.app-shell \{[^}]*height: 100%;[^}]*overflow: hidden;/u);
    expect(stylesheet).toMatch(/\.desktop \.content \{[^}]*overflow-y: auto;/u);
    expect(stylesheet).toMatch(/\.desktop \.sidebar__content \{[^}]*scrollbar-width: none;/u);
  });

  it("draws a snapped time range and opens the event composer with that schedule", async () => {
    mocks.listEvents.mockResolvedValue([]);
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole("region", { name: "Tuesday timeline" });
    Object.defineProperty(tuesday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    Object.defineProperties(tuesday, {
      releasePointerCapture: { value: releasePointerCapture },
      setPointerCapture: { value: setPointerCapture },
    });
    fireEvent.pointerDown(tuesday, { button: 1, pointerId: 10, pointerType: "mouse" });
    fireEvent.pointerDown(tuesday, { button: 0, pointerId: 11, pointerType: "touch" });

    const pointerDown = createEvent.pointerDown(tuesday, { button: 0 });
    Object.defineProperties(pointerDown, {
      button: { value: 0 },
      clientY: { value: 480 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerDown);
    expect(setPointerCapture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(tuesday, { clientY: 520, pointerId: 99 });
    fireEvent.pointerMove(tuesday, { clientY: 482, pointerId: 1 });
    fireEvent.keyDown(tuesday, { key: "Tab" });
    const pointerMove = createEvent.pointerMove(tuesday);
    Object.defineProperties(pointerMove, {
      clientY: { value: 492 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerMove);
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 10 AM to 10:15 AM");
    const pointerUp = createEvent.pointerUp(tuesday);
    Object.defineProperties(pointerUp, {
      clientY: { value: 492 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerUp);
    expect(releasePointerCapture).toHaveBeenCalledWith(1);

    await waitFor(() =>
      expect(document.querySelector(".calendar-floating-nav__composer")).toBeInTheDocument(),
    );
    expect(screen.getByRole("textbox", { name: "Starts hour" })).toHaveValue("10");
    expect(screen.getByRole("textbox", { name: "Starts minute" })).toHaveValue("00");
    expect(screen.getByRole("textbox", { name: "Ends hour" })).toHaveValue("10");
    expect(screen.getByRole("textbox", { name: "Ends minute" })).toHaveValue("15");
  });

  it("honors a full-day default duration for keyboard event creation", async () => {
    mocks.listEvents.mockResolvedValue([]);
    mocks.getWorkspaceSettings.mockResolvedValue({
      workspace: "calendar",
      revision: 1,
      preferences: {
        ...getDefaultWorkspacePreferences("calendar"),
        defaultEventDurationMinutes: 1440,
      },
    });
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole("region", { name: "Tuesday timeline" });
    const target = within(tuesday).getByRole("button", {
      name: "Create an event range on Tuesday with the keyboard",
    });
    fireEvent.keyDown(target, { key: "Enter" });
    fireEvent.keyDown(target, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "Starts date, Jul 14" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ends date, Jul 15" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Starts hour" })).toHaveValue("9");
    expect(screen.getByRole("textbox", { name: "Ends hour" })).toHaveValue("9");
  });

  it("cancels pointer range creation with Escape and creates a keyboard-selected range", async () => {
    mocks.listEvents.mockResolvedValue([]);
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole("region", { name: "Tuesday timeline" });
    Object.defineProperty(tuesday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const pointerDown = createEvent.pointerDown(tuesday, { button: 0 });
    Object.defineProperties(pointerDown, {
      button: { value: 0 },
      clientY: { value: 480 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerDown);
    const pointerMove = createEvent.pointerMove(tuesday);
    Object.defineProperties(pointerMove, {
      clientY: { value: 492 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerMove);
    fireEvent.keyDown(tuesday, { key: "Enter" });
    fireEvent.keyDown(tuesday, { key: "Escape" });
    fireEvent.pointerUp(tuesday, { pointerId: 1 });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.querySelector(".calendar-floating-nav__composer")).not.toBeInTheDocument();

    const keyboardTarget = within(tuesday).getByRole("button", {
      name: "Create an event range on Tuesday with the keyboard",
    });
    keyboardTarget.focus();
    fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    fireEvent.keyDown(keyboardTarget, { key: "Enter" });
    for (let index = 0; index < 50; index += 1) {
      fireEvent.keyDown(keyboardTarget, { key: "ArrowUp" });
    }
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 12 AM to 9 AM");
    for (let index = 0; index < 100; index += 1) {
      fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    }
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 12 AM");
    fireEvent.keyDown(keyboardTarget, { key: "Escape" });
    fireEvent.keyDown(keyboardTarget, { key: "Enter" });
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 10 AM");
    fireEvent.keyDown(keyboardTarget, { key: "ArrowUp" });
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 9:45 AM");
    fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 10:15 AM");
    fireEvent.keyDown(keyboardTarget, { key: "Enter" });
    expect(await screen.findByRole("textbox", { name: "Starts hour" })).toHaveValue("9");
    expect(screen.getByRole("textbox", { name: "Ends minute" })).toHaveValue("15");
  });

  it("labels a range ending at midnight as 12 AM", async () => {
    mocks.listEvents.mockResolvedValue([]);
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole(
      "region",
      { name: "Tuesday timeline" },
      { timeout: 5000 },
    );
    Object.defineProperty(tuesday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const pointerDown = createEvent.pointerDown(tuesday, { button: 0 });
    Object.defineProperties(pointerDown, {
      button: { value: 0 },
      clientY: { value: 1140 },
      pointerId: { value: 2 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerDown);
    const pointerMove = createEvent.pointerMove(tuesday);
    Object.defineProperties(pointerMove, {
      clientY: { value: 1152 },
      pointerId: { value: 2 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerMove);

    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 11:45 PM to 12 AM");
  });

  it("describes all-day, multi-day, and overnight event ranges", async () => {
    const multiDay = {
      ...allDayEvent,
      endsAt: "2026-07-16T00:00:00.000Z",
      id: "66666666-6666-4666-8666-666666666666",
      title: "Retreat",
    };
    const overnight = {
      ...event,
      endsAt: "2026-07-14T01:00:00.000Z",
      id: "77777777-7777-4777-8777-777777777777",
      location: null,
      startsAt: "2026-07-13T23:00:00.000Z",
      title: "Overnight work",
    };
    const crossYear = {
      ...event,
      endsAt: "2027-01-01T01:00:00.000Z",
      id: "77777777-7777-4777-8777-777777777778",
      location: null,
      startsAt: "2026-12-31T23:00:00.000Z",
      title: "New year work",
    };
    mocks.listEvents.mockResolvedValue([allDayEvent, multiDay, overnight, crossYear]);
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [allDayEvent, multiDay],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [overnight, crossYear],
      next: overnight,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [reminder, completedReminder],
      tomorrow: [],
    });
    setup();
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /All day Quiet day/ }));
    expect(screen.getByText("Monday, July 13, 2026 · All day")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: /All day Retreat/ }));
    expect(
      screen.getByText("Monday, July 13, 2026 – Wednesday, July 15, 2026 · All day"),
    ).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: /^11:00 PM Overnight work/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(await screen.findByText("Jul 13, 11:00 PM – Jul 14, 1:00 AM")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Today at a Glance",
      }),
    );
    await browser.click(screen.getByRole("button", { name: /^11:00 PM New year work/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(
      await screen.findByText("Dec 31, 2026, 11:00 PM – Jan 1, 2027, 1:00 AM"),
    ).toBeInTheDocument();
  });

  it("reschedules writable events by drag and rolls back rejected moves", async () => {
    const readonlyEvent = {
      ...event,
      calendarId: googleCalendar.id,
      id: "55555555-5555-4555-8555-555555555555",
      provider: "google" as const,
      title: "Readonly block",
    };
    mocks.listEvents.mockResolvedValue([event, allDayEvent, readonlyEvent]);
    const view = setup("/calendar");
    await screen.findByText("Focus block");
    const focusBlock = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    const monday = screen.getByRole("region", { name: "Monday timeline" });
    const transfer = dragDataTransfer();
    fireEvent.dragOver(monday, { dataTransfer: transfer });
    fireEvent.dragStart(focusBlock, { dataTransfer: transfer });
    expect(focusBlock).toHaveAttribute("draggable", "true");
    expect(monday).toHaveClass("is-drag-target");
    Object.defineProperty(monday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const cancelQueries = vi
      .spyOn(view.queryClient, "cancelQueries")
      .mockRejectedValueOnce(new Error("Event cache unavailable"));
    fireEvent.dragOver(monday, { dataTransfer: transfer });
    dropCalendarEvent(monday, transfer, 480);
    expect(await screen.findByText("Couldn’t move this event. Try again.")).toBeInTheDocument();
    expect(mocks.updateEvent).not.toHaveBeenCalled();
    cancelQueries.mockRestore();

    const successfulTransfer = dragDataTransfer();
    fireEvent.dragStart(focusBlock, { dataTransfer: successfulTransfer });
    dropCalendarEvent(monday, successfulTransfer, 480);
    await waitFor(() =>
      expect(mocks.updateEvent).toHaveBeenCalledWith(id, {
        endsAt: "2026-07-13T11:00:00.000Z",
        startsAt: "2026-07-13T10:00:00.000Z",
        // The move is conditioned on the revision it was dropped from (NOH-150).
        expectedUpdatedAt: event.updatedAt,
        expectedBlockUpdatedAtById: {},
      }),
    );
    fireEvent.dragEnd(focusBlock, { dataTransfer: successfulTransfer });

    let rejectMove: (error: Error) => void = () => undefined;
    mocks.updateEvent.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectMove = reject;
      }),
    );
    const secondTransfer = dragDataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: /^1:00 PM Focus block/ }), {
      dataTransfer: secondTransfer,
    });
    dropCalendarEvent(monday, secondTransfer, 576);
    expect(mocks.updateEvent).toHaveBeenCalled();
    rejectMove(new Error("Provider rejected move"));
    expect(await screen.findByText("Couldn’t move this event. Try again.")).toBeInTheDocument();

    const callsBeforeReadonlyDrop = mocks.updateEvent.mock.calls.length;
    const readonly = screen.getByRole("button", { name: /^1:00 PM Readonly block/ });
    expect(readonly).toHaveAttribute("draggable", "false");
    const readonlyTransfer = dragDataTransfer();
    fireEvent.dragStart(readonly, { dataTransfer: readonlyTransfer });
    dropCalendarEvent(monday, readonlyTransfer, 675);
    expect(mocks.updateEvent).toHaveBeenCalledTimes(callsBeforeReadonlyDrop);
    // Keep the read-only hold independent of Radix's touch context-menu timer.
    const mousePointerDown = () => {
      const pointer = createEvent.pointerDown(readonly);
      Object.defineProperty(pointer, "pointerType", { value: "mouse" });
      fireEvent(readonly, pointer);
    };
    fireEvent.pointerCancel(readonly);
    mousePointerDown();
    expect(
      await screen.findByRole("tooltip", {
        name: "Readonly Google is read-only, so this event can’t be moved.",
      }),
    ).toBeInTheDocument();
    expect(readonly).toHaveClass("is-move-blocked");
    fireEvent.click(readonly);
    expect(screen.queryByText(/write through to Google Calendar/)).not.toBeInTheDocument();
    mousePointerDown();
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    fireEvent.click(readonly);
    expect(screen.queryByText(/write through to Google Calendar/)).not.toBeInTheDocument();
    mousePointerDown();
    fireEvent.click(readonly);
    expect(await screen.findByText(/write through to Google Calendar/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Event" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const browser = userEvent.setup();
    await browser.click(screen.getByRole("button", { name: "View Monday, July 13, 2026" }));
    const dayTimeline = screen.getByRole("region", {
      name: "24-hour schedule with 15-minute marks",
    });
    Object.defineProperty(dayTimeline, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 400, top: 0, width: 400 }),
    });
    const dayTransfer = dragDataTransfer();
    const dayEvent = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    fireEvent.dragStart(dayEvent, { dataTransfer: dayTransfer });
    dragOverCalendarEvent(dayTimeline, dayTransfer, 528);
    expect(screen.getByRole("status")).toHaveAccessibleName("Move to Mon, Jul 13 at 11 AM");
    dragLeaveCalendarEvent(dayTimeline, dayTimeline);
    expect(document.querySelector(".calendar-drag-overlay")).toHaveTextContent("11 AM");
    dragLeaveCalendarEvent(dayTimeline, null);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    dragOverCalendarEvent(dayTimeline, dayTransfer, 528);
    dropCalendarEvent(dayTimeline, dayTransfer, 528);
    await waitFor(() =>
      expect(mocks.updateEvent).toHaveBeenCalledTimes(callsBeforeReadonlyDrop + 1),
    );
    fireEvent.contextMenu(dayTimeline, { clientY: 528 });
    await browser.click(await screen.findByRole("menuitem", { name: "New event here" }));
    expect(await screen.findByRole("dialog", { name: "Create event" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.contextMenu(dayTimeline, { clientY: 528 });
    expect(screen.getByRole("menuitem", { name: "Paste event" })).toBeEnabled();
    await browser.keyboard("{Escape}");
    fireEvent.contextMenu(dayEvent);
    expect(await screen.findByRole("menuitem", { name: "Copy event" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete event" })).toBeInTheDocument();
    await browser.keyboard("{Escape}");

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    const allDay = await screen.findByRole("button", { name: /All day Quiet day/ });
    const targetDay = screen
      .getByRole("button", { name: "View Tuesday, July 14, 2026" })
      .closest("section") as HTMLElement;
    const monthTransfer = dragDataTransfer(false);
    fireEvent.dragOver(targetDay, { dataTransfer: monthTransfer });
    fireEvent.dragStart(allDay, { dataTransfer: monthTransfer });
    fireEvent.dragOver(targetDay, { dataTransfer: monthTransfer });
    dropCalendarEvent(targetDay, monthTransfer);
    await waitFor(() =>
      expect(mocks.updateEvent).toHaveBeenCalledWith(secondId, {
        endsAt: "2026-07-15T00:00:00.000Z",
        startsAt: "2026-07-14T00:00:00.000Z",
        expectedUpdatedAt: allDayEvent.updatedAt,
        expectedBlockUpdatedAtById: {},
      }),
    );
    fireEvent.dragEnd(allDay, { dataTransfer: monthTransfer });

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    const contextualEvent = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const writeEvent = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    fireEvent.contextMenu(contextualEvent);
    await browser.click(await screen.findByRole("menuitem", { name: "Copy event" }));
    expect(writeEvent).toHaveBeenCalledWith(JSON.stringify(event));

    fireEvent.contextMenu(contextualEvent);
    await browser.click(await screen.findByRole("menuitem", { name: "Duplicate event" }));
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Focus block copy" }),
      ),
    );

    fireEvent.contextMenu(contextualEvent);
    await browser.click(await screen.findByRole("menuitem", { name: "Cut event" }));
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Cut event?" })).getByRole("button", {
        name: "Cut event",
      }),
    );
    await waitFor(() => expect(mocks.deleteEvent).toHaveBeenCalledWith(id));
    view.unmount();
  }, 15_000);
});
