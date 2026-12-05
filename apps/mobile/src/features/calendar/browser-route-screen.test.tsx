// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BrowserCalendar from "../../app/(workspaces)/calendar.web";
import { CalendarEventNavigation } from "./ui";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const id = "f1000000-0000-4000-8000-0000000000c9";
const h = vi.hoisted(() => ({
  search: "",
  navigate: vi.fn(),
  event: undefined as { recurrence: string[] } | undefined,
  screen: undefined as
    | undefined
    | {
        view: string;
        day: unknown;
        setDay: (day: unknown) => void;
        setView: (view: string) => void;
      },
}));
vi.mock("@personal-os/web/expo-host", () => ({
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
}));
vi.mock("./data", () => ({ useCalendarEvent: () => ({ data: h.event }) }));
vi.mock("./event-detail", () => ({
  CalendarEventRecord: ({ id }: { id: string }) => <p>event {id}</p>,
}));
vi.mock("./ui", async () => {
  const { createContext } = await import("react");
  return { CalendarEventNavigation: createContext((_: unknown) => {}) };
});
vi.mock("./workspace", () => ({
  CalendarScreen: ({ browser }: { browser: NonNullable<typeof h.screen> }) => {
    h.screen = browser;
    const open = useContext(CalendarEventNavigation);
    return (
      <button type="button" onClick={() => open({ id, recurrence: [] } as never)}>
        open row
      </button>
    );
  },
}));

beforeEach(() => {
  h.navigate.mockReset();
  h.event = undefined;
  h.screen = undefined;
});
afterEach(cleanup);

it("enters on the written date and view and keeps grid options through every change", () => {
  h.search = "?date=2026-11-17&view=agenda&weekends=0&follow=0";
  render(<BrowserCalendar />);
  expect(h.screen?.view).toBe("Agenda");
  expect(h.screen?.day).toEqual({ year: 2026, month: 11, day: 17 });
  h.screen?.setView("Week");
  expect(h.navigate).toHaveBeenLastCalledWith(
    "/calendar?view=week&date=2026-11-17&follow=0&weekends=0",
  );
  h.screen?.setDay({ year: 2026, month: 11, day: 18 });
  expect(h.navigate).toHaveBeenLastCalledWith(
    "/calendar?view=agenda&date=2026-11-18&follow=0&weekends=0",
  );
  h.screen?.setDay(null);
  expect(h.navigate).toHaveBeenLastCalledWith("/calendar?view=agenda&weekends=0");
  fireEvent.click(screen.getByText("open row"));
  expect(h.navigate).toHaveBeenLastCalledWith(
    `/calendar?view=agenda&date=2026-11-17&event=${id}&follow=0&weekends=0`,
  );
});

it("shows a linked event from the search link and closes it into the grid at that date", () => {
  h.search = `?date=2026-11-17&event=${id}&follow=0`;
  render(<BrowserCalendar />);
  expect(screen.getByText(`event ${id}`)).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Close event"));
  expect(h.navigate).toHaveBeenLastCalledWith("/calendar?date=2026-11-17&follow=0");
});

it("hands a recurring occurrence to the week grid in place", () => {
  h.search = `?view=day&date=2026-11-17&event=${id}`;
  h.event = { recurrence: ["RRULE:FREQ=WEEKLY"] };
  render(<BrowserCalendar />);
  expect(screen.queryByText(`event ${id}`)).toBeNull();
  expect(h.navigate).toHaveBeenCalledWith(`/calendar?view=week&date=2026-11-17&event=${id}`, {
    replace: true,
  });
});
