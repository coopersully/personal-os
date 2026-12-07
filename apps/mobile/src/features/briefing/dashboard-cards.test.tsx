// @vitest-environment jsdom
import {
  resolveTodayDashboard,
  type TodayCard,
  type TodayDashboard,
  todayCards,
} from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode, Ref } from "react";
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
    nativeID,
    ref,
    dataSet,
    onLayout,
    accessibilityLabel,
  }: PropsWithChildren<{
    nativeID?: string;
    ref?: Ref<HTMLDivElement>;
    dataSet?: { dragState?: string };
    accessibilityLabel?: string;
    onLayout?: (event: unknown) => void;
  }>) => (
    <div id={nativeID} ref={ref} data-drag-state={dataSet?.dragState}>
      {nativeID && onLayout && (
        <button
          type="button"
          onClick={() => onLayout({ nativeEvent: { layout: { height: 120 } } })}
        >
          Measure {nativeID}
        </button>
      )}
      {accessibilityLabel === "Today cards" && onLayout && (
        <button type="button" onClick={() => onLayout({ nativeEvent: { layout: { width: 380 } } })}>
          Narrow dashboard
        </button>
      )}
      {onLayout && accessibilityLabel === "Today cards" && (
        <button type="button" onClick={() => onLayout({ nativeEvent: { layout: { width: 900 } } })}>
          Resize dashboard
        </button>
      )}
      {children}
    </div>
  ),
}));

import { CardHeaderActions } from "../../components/card-header-actions";

const nodes = Object.fromEntries(
  todayCards.map((card) => [
    card,
    <span key={card}>
      {card} content
      <CardHeaderActions />
    </span>,
  ]),
) as Record<TodayCard, ReactNode>;
vi.mock("../auth/context", () => ({ useOptionalAuth: () => null }));
const date = "2026-11-22";
const board = resolveTodayDashboard(
  date,
  3,
  {
    weather: { pin: 2, daily: { date, visible: true } },
    money: { daily: { date, visible: false } },
    time: { always: true },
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
  expect(screen.queryByText("Rain at noon.")).toBeNull();
  fireEvent.click(button("Weather agent note"));
  expect(screen.getByText("Rain at noon.")).toBeVisible();
  expect(screen.queryByText("money content")).toBeNull();
  fireEvent.click(button("Resize dashboard"));
  expect(screen.getByText("weather content")).toBeVisible();
  fireEvent.click(button("Cards"));
  fireEvent.click(button(/Weather, Pinned · Shown today/));
  fireEvent.click(button("Unpin"));
  expect(h.save).toHaveBeenLastCalledWith("weather", "unpin");
  fireEvent.click(button(/Money, Hidden today/));
  fireEvent.click(button("Show today"));
  expect(h.save).toHaveBeenLastCalledWith("money", "show");
  for (const [label, action] of [
    ["Hide today", "hide"],
    ["Pin here", "pin"],
    ["Always hide", "always"],
  ] as const) {
    fireEvent.click(button(/Today’s events, Shown/));
    fireEvent.click(button(label));
    if (action === "pin") expect(h.save).toHaveBeenLastCalledWith("schedule", action, 1);
    else expect(h.save).toHaveBeenLastCalledWith("schedule", action);
  }
  expect(screen.queryByRole("button", { name: /Mail highlights|Goal progress/ })).toBeNull();
  fireEvent.click(button(/Available time, Always hidden/));
  expect(button("Show today")).toBeDisabled();
  expect(button("Hide today")).toBeDisabled();
  fireEvent.click(button("Automatic"));
  expect(h.save).toHaveBeenLastCalledWith("time", "auto");
  expect(screen.queryByRole("button", { name: "Automatic" })).toBeNull();
  fireEvent.click(button("Close Dashboard cards"));
  expect(screen.queryByText("Morning brief")).toBeNull();
});
it("wraps the morning hour, switches Sunday reviews and guards pending changes and empty layouts", () => {
  const h = mount(undefined);
  fireEvent.click(button("Cards"));
  fireEvent.click(button(/Money, Hidden/));
  expect(button("Show today")).toBeDisabled();
  h.update(board);
  fireEvent.click(button("Earlier"));
  expect(h.saveMorningHour).toHaveBeenLastCalledWith(23);
  fireEvent.click(screen.getByRole("switch", { name: "Sunday check-in" }));
  expect(h.saveWeeklyPreference).toHaveBeenLastCalledWith(true);
  h.update({ ...board, morningHour: 23, weeklyReviewEnabled: true, slots: [] });
  expect(screen.getByText("11 PM · America/Chicago")).toBeVisible();
  fireEvent.click(button("Later"));
  expect(h.saveMorningHour).toHaveBeenLastCalledWith(0);
  fireEvent.click(screen.getByRole("switch", { name: "Sunday check-in" }));
  expect(h.saveWeeklyPreference).toHaveBeenLastCalledWith(false);
  expect(screen.getByText("Choose a card to show in Cards.")).toBeVisible();
  h.update(board, true);
  expect(button("Earlier")).toBeDisabled();
  expect(screen.getByRole("switch", { name: "Sunday check-in" })).toBeDisabled();
});

it("pins at a chosen destination while preserving another card’s reserved slot", () => {
  const h = mount(board);
  fireEvent.click(button("Move or pin Schedule"));
  expect(screen.queryByRole("button", { name: "Pin here · Position 3" })).toBeNull();
  fireEvent.click(button("Pin here · Position 2"));
  expect(h.save).toHaveBeenCalledWith("schedule", "pin", 1);
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
});

function pointer(handle: HTMLElement, type: string, x: number, y: number, primary = true) {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: primary } });
  fireEvent(handle, event);
}
function prepareDrag() {
  const h = mount(board);
  fireEvent.click(button("Resize dashboard"));
  for (const item of screen.getAllByRole("button", { name: /^Measure today-card-slot/ }))
    fireEvent.click(item);
  const handle = button("Move or pin Schedule");
  Object.defineProperty(handle, "setPointerCapture", { value: vi.fn() });
  return { ...h, handle };
}
it("shows a moving card and a landing preview before pinning into the other column", async () => {
  const { handle, save } = prepareDrag();
  const card = handle.closest("[data-drag-state]");
  pointer(handle, "pointerdown", 30, 20);
  pointer(handle, "pointermove", 32, 21);
  expect(card).toHaveAttribute("data-drag-state", "idle");
  pointer(handle, "pointermove", 550, 25);
  expect(card).toHaveAttribute("data-drag-state", "lifted");
  expect(document.querySelector('[data-drag-state="shifting"]')).toBeTruthy();
  expect(document.getElementById("today-card-landing")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  pointer(handle, "pointerup", 550, 25);
  await waitFor(() => expect(card).toHaveAttribute("data-drag-state", "idle"));
  expect(save).toHaveBeenCalledExactlyOnceWith("schedule", "pin", 1);
  expect(document.getElementById("today-card-landing")).toBeNull();
});
it.each([
  "escape",
  "resize",
  "revision",
  "cancel",
  "outside",
] as const)("cancels a drag without pinning on %s", (reason) => {
  const { handle, save, update } = prepareDrag();
  pointer(handle, "pointerdown", 30, 20);
  pointer(handle, "pointermove", 50, 30);
  expect(document.getElementById("today-card-landing")).toBeTruthy();
  if (reason === "escape") fireEvent.keyDown(handle, { key: "Escape" });
  if (reason === "resize") fireEvent.click(button("Narrow dashboard"));
  if (reason === "revision") update({ ...board, revision: board.revision + 1 });
  if (reason === "cancel") pointer(handle, "pointercancel", 50, 30);
  if (reason === "outside") {
    pointer(handle, "pointermove", -30, 25);
    expect(document.getElementById("today-card-landing")).toBeNull();
  }
  pointer(handle, "pointerup", reason === "outside" ? -30 : 50, 30);
  expect(document.querySelector('[data-drag-state="lifted"]')).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
it("ignores secondary pointers and treats a primary tap as a pin-menu request", () => {
  const { handle, save } = prepareDrag();
  pointer(handle, "pointerdown", 30, 20, false);
  pointer(handle, "pointermove", 100, 75, false);
  pointer(handle, "pointerup", 100, 75, false);
  expect(screen.queryByText("Pin Schedule")).toBeNull();
  pointer(handle, "pointerdown", 30, 20);
  pointer(handle, "pointerup", 30, 20);
  expect(screen.getByText("Pin Schedule")).toBeVisible();
  fireEvent.click(button("Close Pin Schedule"));
  expect(screen.queryByText("Pin Schedule")).toBeNull();
  expect(save).not.toHaveBeenCalled();
});
