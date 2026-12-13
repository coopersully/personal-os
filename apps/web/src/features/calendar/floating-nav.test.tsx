// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MotionProvider } from "@/components/motion-provider.js";
import { CalendarFloatingNav } from "./floating-nav.js";

vi.mock("../../api.js", () => ({
  api: {
    getWorkspaceSettings: vi.fn().mockResolvedValue({ revision: 0, preferences: {} }),
    getDomainProfile: vi.fn().mockResolvedValue(null),
  },
}));

const user = { id: "user-1" } as User;
const calendar = {
  accountId: null,
  color: "#777ce3",
  id: "calendar-1",
  isPrimary: true,
  isSelected: true,
  isWritable: true,
  lastSyncedAt: null,
  name: "Personal",
  provider: "local" as const,
  timezone: "UTC",
};

function renderCalendar() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MotionProvider>
        <MemoryRouter>
          <CalendarFloatingNav
            anchor={{ day: 23, month: 8, year: 2026 }}
            calendars={[calendar]}
            onNavigate={vi.fn()}
            timeZone="UTC"
            user={user}
          />
        </MemoryRouter>
      </MotionProvider>
    </QueryClientProvider>,
  );
}

it("keeps date and create actions in the bottom floating region", () => {
  render(
    <MotionProvider>
      <MemoryRouter>
        <CalendarFloatingNav
          anchor={{ day: 23, month: 8, year: 2026 }}
          calendars={[]}
          onNavigate={vi.fn()}
          timeZone="UTC"
          user={user}
        />
      </MemoryRouter>
    </MotionProvider>,
  );

  const actions = screen.getByRole("navigation", { name: "Calendar actions" });
  expect(actions.closest('.calendar-floating-nav[data-align="end"]')).not.toBeNull();
  expect(actions.closest(".workspace-app-bar")).toBeNull();
  expect(Array.from(actions.querySelectorAll("button"), (button) => button.ariaLabel)).toEqual([
    "Choose date",
    "Create event",
  ]);
});

it("opens centered dialogs while keeping the bottom actions mounted", async () => {
  const browser = userEvent.setup();
  renderCalendar();
  const actions = screen.getByRole("navigation", { name: "Calendar actions" });
  await browser.click(screen.getByRole("button", { name: "Choose date" }));
  expect(screen.getByRole("dialog", { name: "Choose date" })).toHaveAttribute(
    "data-presentation",
    "dialog",
  );
  expect(actions).toBeInTheDocument();
  await browser.click(screen.getByRole("button", { name: "Close" }));
  await browser.click(screen.getByRole("button", { name: "Create event" }));
  expect(screen.getByRole("dialog", { name: "Create event" })).toHaveAttribute(
    "data-presentation",
    "dialog",
  );
  expect(actions).toBeInTheDocument();
});

it("moves focus into each surface and restores it to the triggering action", async () => {
  const browser = userEvent.setup();
  renderCalendar();

  await browser.click(screen.getByRole("button", { name: "Choose date" }));
  await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  expect(screen.getByLabelText("Jump to date")).toContainElement(document.activeElement);
  await browser.keyboard("{Escape}");
  expect(await screen.findByRole("button", { name: "Choose date" })).toHaveFocus();

  await browser.click(screen.getByRole("button", { name: "Create event" }));
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
  await browser.keyboard("{Escape}");
  expect(await screen.findByRole("button", { name: "Create event" })).toHaveFocus();
});

it("lets the schedule controls size to content around a flexible duration line", () => {
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));

  expect(document.querySelectorAll('[data-layout="schedule-control"]')).toHaveLength(2);
  expect(document.querySelector('[data-layout="duration-fill"]')).toBeInTheDocument();
});

it("collapses optional event fields back into add actions", () => {
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));

  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  expect(screen.getByRole("combobox", { name: "Location" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove location" }));
  expect(screen.getByRole("button", { name: "Add location" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Add conferencing" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove conferencing" }));
  expect(screen.getByRole("button", { name: "Add conferencing" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove related link" }));
  expect(screen.getByRole("button", { name: "Add link" })).toBeInTheDocument();
});

it("moves an earlier end date forward when the start date changes", () => {
  vi.useFakeTimers({ now: new Date("2026-08-23T12:00:00.000Z"), shouldAdvanceTime: true });
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));

  fireEvent.click(screen.getByRole("button", { name: /^Starts date,/ }));
  fireEvent.click(screen.getByRole("button", { name: /Monday, August 24th, 2026/ }));

  expect(screen.getByRole("button", { name: "Ends date, Aug 24" })).toBeInTheDocument();
  vi.useRealTimers();
});

it("repairs a manually selected end time when a later start makes it invalid", async () => {
  vi.useFakeTimers({ now: new Date("2026-08-23T12:00:00.000Z"), shouldAdvanceTime: true });
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));

  fireEvent.change(screen.getByRole("textbox", { name: "Ends hour" }), {
    target: { value: "330" },
  });
  const startHour = screen.getByRole("textbox", { name: "Starts hour" });
  fireEvent.focus(startHour);
  fireEvent.change(startHour, {
    target: { value: "630" },
  });

  await waitFor(() => expect(screen.getByRole("textbox", { name: "Ends hour" })).toHaveValue("7"));
  expect(screen.getByRole("textbox", { name: "Ends minute" })).toHaveValue("30");
  expect(screen.getByRole("button", { name: "Ends AM or PM, PM" })).toBeInTheDocument();
  vi.useRealTimers();
});

it("accepts shorthand time typing and an explicit meridiem", async () => {
  vi.useFakeTimers({ now: new Date("2026-08-23T12:00:00.000Z"), shouldAdvanceTime: true });
  const browser = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));

  fireEvent.change(screen.getByRole("textbox", { name: "Starts hour" }), {
    target: { value: "230" },
  });
  expect(screen.getByRole("textbox", { name: "Starts hour" })).toHaveValue("2");
  expect(screen.getByRole("textbox", { name: "Starts minute" })).toHaveValue("30");
  await browser.click(screen.getByRole("button", { name: "Starts AM or PM, PM" }));
  await browser.click(await screen.findByRole("menuitemradio", { name: "AM" }));
  expect(screen.getByRole("button", { name: "Starts AM or PM, AM" })).toBeInTheDocument();
  vi.useRealTimers();
});

it("keeps minute entry unformatted until both digits are typed", () => {
  vi.useFakeTimers({ now: new Date("2026-08-23T12:00:00.000Z"), shouldAdvanceTime: true });
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));
  const minute = screen.getByRole("textbox", { name: "Starts minute" });

  fireEvent.change(minute, { target: { value: "" } });
  fireEvent.change(minute, { target: { value: "3" } });
  expect(minute).toHaveValue("3");
  fireEvent.change(minute, { target: { value: "30" } });
  expect(minute).toHaveValue("30");
  vi.useRealTimers();
});

it("selects time segments for replacement and advances completed hours to minutes", () => {
  vi.useFakeTimers({ now: new Date("2026-08-23T12:00:00.000Z"), shouldAdvanceTime: true });
  renderCalendar();
  fireEvent.click(screen.getByRole("button", { name: "Create event" }));
  const hour = screen.getByRole("textbox", { name: "Starts hour" });
  const minute = screen.getByRole("textbox", { name: "Starts minute" });

  fireEvent.focus(hour);
  fireEvent.change(hour, { target: { value: "6" } });
  expect(hour).toHaveValue("6");
  expect(minute).toHaveFocus();
  vi.useRealTimers();
});

it("floats Mac event creation at the trailing edge and restores focus after dismissal", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const media = window.matchMedia;
  vi.stubGlobal("matchMedia", (query: string) => ({
    ...media?.(query),
    matches: query === "(min-width: 901px)",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  try {
    const browser = userEvent.setup();
    renderCalendar();
    const trigger = screen.getByRole("button", { name: "New event" });
    expect(trigger.closest(".workspace-header-controls")).toBeNull();
    expect(trigger.closest(".floating-action-region")).toHaveAttribute("data-align", "end");
    expect(trigger.querySelector("svg")).not.toBeNull();
    await browser.click(trigger);
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  } finally {
    vi.unstubAllGlobals();
  }
});
