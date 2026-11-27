// @vitest-environment jsdom
import {
  resolveTodayDashboard,
  type TodayCard,
  type TodayDashboard,
  todayCards,
} from "@personal-os/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TodayCards } from "./dashboard-cards";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  View: ({
    children,
    onLayout,
  }: PropsWithChildren<{ accessibilityLabel?: string; onLayout?: (event: unknown) => void }>) => (
    <div>
      {onLayout && (
        <button type="button" onClick={() => onLayout({ nativeEvent: { layout: { width: 900 } } })}>
          Resize dashboard
        </button>
      )}
      {children}
    </div>
  ),
}));
const nodes = Object.fromEntries(
  todayCards.map((card) => [card, <span key={card}>{card} content</span>]),
) as Record<TodayCard, ReactNode>;
vi.mock("../auth/context", () => ({ useOptionalAuth: () => null }));
const date = "2026-11-22";
const board = resolveTodayDashboard(
  date,
  3,
  {
    weather: { pin: 2, daily: { date, visible: true } },
    money: { daily: { date, visible: false } },
    mail: { always: true },
  },
  {
    reason: "morning",
    cards: ["schedule", "money", "mail"],
    summaries: { weather: "Rain at noon." },
  },
  true,
  0,
  false,
);
function mount(initial: TodayDashboard | undefined) {
  const actions = { save: vi.fn(), saveMorningHour: vi.fn(), saveWeeklyPreference: vi.fn() };
  const element = (board: TodayDashboard | undefined, busy = false) => (
    <TodayCards board={board} busy={busy} timezone="America/Chicago" {...actions}>
      {nodes}
    </TodayCards>
  );
  const result = render(element(initial));
  return {
    ...actions,
    update: (next: TodayDashboard | undefined, busy = false) =>
      result.rerender(element(next, busy)),
  };
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
afterEach(cleanup);
it("shows server visibility and pin state across layouts and submits explicit preference changes", () => {
  const h = mount(board);
  expect(screen.getByText("Rain at noon.")).toBeVisible();
  expect(screen.queryByText("money content")).toBeNull();
  fireEvent.click(button("Resize dashboard"));
  expect(screen.getByText("weather content")).toBeVisible();
  fireEvent.click(button("Cards"));
  fireEvent.click(button(/Weather Pinned · Shown today/));
  fireEvent.click(button("Unpin"));
  expect(h.save).toHaveBeenLastCalledWith("weather", "unpin");
  fireEvent.click(button(/Money Hidden today/));
  fireEvent.click(button("Show today"));
  expect(h.save).toHaveBeenLastCalledWith("money", "show");
  fireEvent.click(button(/Schedule Shown/));
  for (const [label, action] of [
    ["Hide today", "hide"],
    ["Pin here", "pin"],
    ["Always hide", "always"],
  ] as const) {
    fireEvent.click(button(label));
    expect(h.save).toHaveBeenLastCalledWith("schedule", action);
  }
  fireEvent.click(button(/Mail highlights Always hidden/));
  expect(button("Show today")).toBeDisabled();
  expect(button("Hide today")).toBeDisabled();
  fireEvent.click(button("Automatic"));
  expect(h.save).toHaveBeenLastCalledWith("mail", "auto");
  fireEvent.click(button(/Mail highlights Always hidden/));
  expect(screen.queryByRole("button", { name: "Automatic" })).toBeNull();
  fireEvent.click(button("Close cards"));
  expect(screen.queryByText("Morning brief")).toBeNull();
});
it("wraps the morning hour, switches Sunday reviews and guards pending changes and empty layouts", () => {
  const h = mount(undefined);
  fireEvent.click(button("Cards"));
  fireEvent.click(button(/Money Hidden/));
  expect(button("Show today")).toBeDisabled();
  h.update(board);
  fireEvent.click(button("Earlier"));
  expect(h.saveMorningHour).toHaveBeenLastCalledWith(23);
  fireEvent.click(button("Turn on"));
  expect(h.saveWeeklyPreference).toHaveBeenLastCalledWith(true);
  h.update({ ...board, morningHour: 23, weeklyReviewEnabled: true, slots: [] });
  expect(screen.getByText("11 PM · America/Chicago")).toBeVisible();
  fireEvent.click(button("Later"));
  expect(h.saveMorningHour).toHaveBeenLastCalledWith(0);
  fireEvent.click(button("Turn off"));
  expect(h.saveWeeklyPreference).toHaveBeenLastCalledWith(false);
  expect(screen.getByText("Choose a card to show in Cards.")).toBeVisible();
  h.update(board, true);
  expect(button("Earlier")).toBeDisabled();
  expect(button("Turn on")).toBeDisabled();
});
