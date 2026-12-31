// @vitest-environment jsdom
import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DayAside } from "./day-aside.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/modal", () => ({ Modal: () => null }));
vi.mock("../../components/sheet-header", () => ({ SheetHeader: () => null }));
vi.mock("../../components/chevron", () => ({ Chevron: () => null }));
vi.mock("./agenda-days", () => ({
  AgendaDays: ({ from, days }: { from: LocalDate; days: number }) => (
    <p>{`${days} day from ${from.month}/${from.day}`}</p>
  ),
}));
vi.mock("./data", () => ({
  useWeekStart: () => "sunday",
  useCalendarEvents: () => ({
    data: [
      { startsAt: "2026-11-20T15:00:00.000Z", endsAt: "2026-11-20T16:00:00.000Z" } as CalendarEvent,
    ],
  }),
}));

afterEach(cleanup);

it("shows the day's agenda under a month that pages and picks another day", () => {
  const onPick = vi.fn();
  const day = { year: 2026, month: 11, day: 17 };
  render(
    <DayAside
      day={day}
      today={day}
      timeZone="UTC"
      events={[]}
      items={[]}
      calendars={new Map()}
      loading={false}
      onPick={onPick}
    />,
  );
  expect(screen.getByText("1 day from 11/17")).toBeVisible();
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Friday, November 20, has events" }));
  expect(onPick).toHaveBeenCalledWith({ year: 2026, month: 11, day: 20 });
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByRole("heading", { name: "December 2026" })).toBeVisible();
});
