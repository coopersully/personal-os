// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BrowserCalendar from "../../app/(workspaces)/calendar/index.web";
import { CalendarEventNavigation } from "./ui";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const id = "f1000000-0000-4000-8000-0000000000c9";
const h = vi.hoisted(() => ({
  search: "",
  width: 1280,
  preferences: { ready: true, calendarView: "auto", showWeekends: true } as {
    ready: boolean;
    calendarView: string;
    showWeekends: boolean;
  },
  grid: undefined as
    | undefined
    | {
        view: string;
        includeWeekends: boolean;
        destination: Record<string, unknown>;
        navigate: (href: string) => void;
      },
  navigate: vi.fn(),
}));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => ({ pathname: "/calendar", search: h.search }),
  useRendererNavigate: () => h.navigate,
}));
vi.mock("../../theme", () => ({ useTheme: () => ({ ink: "#000" }) }));
vi.mock("react-native", () => ({
  Pressable: ({
    accessibilityLabel,
    onPress,
    children,
  }: {
    accessibilityLabel: string;
    onPress: () => void;
    children: React.ReactNode;
  }) => (
    <button type="button" aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
  Text: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  View: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
    <p role="progressbar" aria-label={accessibilityLabel} />
  ),
  useWindowDimensions: () => ({ width: h.width, height: 900 }),
}));
vi.mock("./data", () => ({ useCalendarLayoutPreferences: () => h.preferences }));
vi.mock("./grid.web", () => ({
  BrowserCalendarGrid: (props: NonNullable<typeof h.grid>) => {
    h.grid = props;
    const open = useContext(CalendarEventNavigation);
    return (
      <button type="button" onClick={() => open({ id } as never)}>
        grid {props.view}
      </button>
    );
  },
}));
vi.mock("./event-detail", () => ({
  CalendarEventRecord: ({ id }: { id: string }) => <p>event {id}</p>,
}));
vi.mock("./ui", async () => {
  const { createContext } = await import("react");
  return { CalendarEventNavigation: createContext((_: unknown) => {}) };
});
beforeEach(() => {
  h.navigate.mockReset();
  h.grid = undefined;
  h.width = 1280;
  h.preferences = { ready: true, calendarView: "auto", showWeekends: true };
});
afterEach(cleanup);

it("draws every view in the one frame, with the date and options of its address", () => {
  for (const view of ["day", "agenda", "next", "week", "month"]) {
    h.search = `?date=2026-11-17&view=${view}&weekends=0&follow=0`;
    const page = render(<BrowserCalendar />);
    expect(h.grid?.view.toLowerCase()).toBe(view);
    expect(h.grid?.includeWeekends).toBe(false);
    expect(h.grid?.destination).toEqual({
      family: "calendar",
      view,
      date: "2026-11-17",
      weekends: false,
      follow: false,
    });
    fireEvent.click(screen.getByText(/^grid/));
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/calendar?view=${view}&date=2026-11-17&event=${id}&follow=0&weekends=0`,
    );
    page.unmount();
  }
  h.grid?.navigate("/calendar?view=week");
  expect(h.navigate).toHaveBeenLastCalledWith("/calendar?view=week");
});

it("shows a linked event from the search link and closes it into the grid at that date", () => {
  h.search = `?date=2026-11-17&event=${id}&follow=0`;
  render(<BrowserCalendar />);
  expect(screen.getByText(`event ${id}`)).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Close event"));
  expect(h.navigate).toHaveBeenLastCalledWith("/calendar?date=2026-11-17&follow=0");
});

it("shows a repeating event's occurrence in place instead of handing it to the week grid", () => {
  h.search = `?view=day&date=2026-11-17&event=${id}`;
  render(<BrowserCalendar />);
  expect(screen.getByText(`event ${id}`)).toBeTruthy();
  expect(h.navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("Close event"));
  expect(h.navigate).toHaveBeenLastCalledWith("/calendar?view=day&date=2026-11-17");
});

it("opens bare Calendar on the week grid when wide and Next when narrow, and a dated address on a grid", () => {
  h.search = "";
  const wide = render(<BrowserCalendar />);
  expect(screen.getByText("grid Week")).toBeTruthy();
  wide.unmount();
  h.width = 390;
  const bare = render(<BrowserCalendar />);
  expect(h.grid?.view).toBe("Next");
  h.width = 1280;
  // The address is not rewritten: reload keeps following the preference.
  expect(h.navigate).not.toHaveBeenCalled();
  bare.unmount();
  h.search = "?date=2026-11-17";
  const view = render(<BrowserCalendar />);
  expect(screen.getByText("grid Week")).toBeTruthy();
  expect(h.grid?.includeWeekends).toBe(true);
  view.unmount();
  h.width = 400;
  render(<BrowserCalendar />);
  expect(h.grid?.view).toBe("Day");
});

it("follows the account's stored layout and weekends until the address names its own", () => {
  h.preferences = { ready: true, calendarView: "month", showWeekends: false };
  h.search = "?date=2026-11-17&follow=0";
  const view = render(<BrowserCalendar />);
  expect(screen.getByText("grid Month")).toBeTruthy();
  expect(h.grid?.destination).toEqual({ family: "calendar", date: "2026-11-17", follow: false });
  view.unmount();
  h.search = "?view=week&weekends=1";
  render(<BrowserCalendar />);
  expect(screen.getByText("grid Week")).toBeTruthy();
  expect(h.grid?.includeWeekends).toBe(true);
});

it("waits for the preference before choosing a layout, and opens a written one at once", () => {
  h.preferences = { ready: false, calendarView: "auto", showWeekends: true };
  h.search = "";
  const view = render(<BrowserCalendar />);
  expect(screen.getByLabelText("Loading calendar")).toBeTruthy();
  view.unmount();
  h.search = "?view=agenda";
  const agenda = render(<BrowserCalendar />);
  expect(h.grid?.view).toBe("Agenda");
  agenda.unmount();
  // A grid with no written weekends waits too, so it does not redraw without them.
  h.search = "?view=week";
  render(<BrowserCalendar />);
  expect(screen.getByLabelText("Loading calendar")).toBeTruthy();
});

it("opens an event from the grid in place and closes back to the same grid", () => {
  h.search = "?view=week&date=2026-11-17&weekends=0";
  render(<BrowserCalendar />);
  fireEvent.click(screen.getByText("grid Week"));
  expect(h.navigate).toHaveBeenLastCalledWith(
    `/calendar?view=week&date=2026-11-17&event=${id}&weekends=0`,
  );
});
