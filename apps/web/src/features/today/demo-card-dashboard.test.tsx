// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DemoCardDashboard } from "./demo-card-dashboard";

afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem("personal-os:demo:today-cards:midnight-test");
});

it("expires day overrides at planning midnight and preserves hidden cards and pinned slots", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-25T05:59:59Z"));
  localStorage.setItem(
    "personal-os:demo:today-cards:midnight-test",
    JSON.stringify({
      money: { visibility: "hide", date: "2026-11-24" },
      weather: { visibility: "show", date: "2026-11-24", slot: 2 },
      schedule: { visibility: "always" },
    }),
  );
  render(
    <DemoCardDashboard
      userId="midnight-test"
      timeZone="America/Chicago"
      decisions="questions"
      schedule="events"
      tasks="commitments"
      weather="forecast"
    />,
  );
  const pinned = screen.getByRole("region", { name: "Weather" });
  const position = () => Array.from(pinned.parentElement!.children).indexOf(pinned);
  expect(position()).toBe(2);
  expect(screen.queryByRole("region", { name: "Money" })).toBeNull();
  act(() => vi.advanceTimersByTime(1100));
  expect(screen.getByRole("region", { name: "Money" })).toBeVisible();
  expect(screen.queryByRole("region", { name: "Schedule" })).toBeNull();
  expect(position()).toBe(2);
});

it("lets the user customize and pin cards and refreshes saved visibility from another tab", () => {
  const key = "personal-os:demo:today-cards:midnight-test";
  localStorage.setItem(key, "invalid json");
  render(
    <DemoCardDashboard
      userId="midnight-test"
      timeZone="UTC"
      decisions="questions"
      schedule="events"
      tasks="commitments"
      weather="forecast"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Cards" }));
  const choose = (title: string, value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name: title + " visibility" }), {
      target: { value },
    });
  choose("Weather", "show");
  choose("Money", "hide");
  choose("Schedule", "always");
  choose("Schedule", "auto");
  fireEvent.keyDown(screen.getByText("Dashboard cards"), { key: "Escape" });
  expect(screen.queryByRole("region", { name: "Money" })).toBeNull();
  const pin = screen.getByRole("button", { name: "Pin Weather" });
  fireEvent.click(pin);
  expect(screen.getByRole("button", { name: "Unpin Weather" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "Unpin Weather" }));
  expect(JSON.parse(localStorage.getItem(key) ?? "{}").weather.slot).toBeUndefined();
  localStorage.setItem(key, JSON.stringify({ weather: { visibility: "always" } }));
  fireEvent(window, new StorageEvent("storage", { key: "unrelated" }));
  expect(screen.getByText("forecast")).toBeVisible();
  fireEvent(window, new StorageEvent("storage", { key }));
  expect(screen.queryByText("forecast")).toBeNull();
  expect(screen.getByRole("region", { name: "Money" })).toBeVisible();
});

function renderDashboard(userId = "midnight-test") {
  return render(
    <DemoCardDashboard
      userId={userId}
      timeZone="UTC"
      decisions="questions"
      schedule="events"
      tasks="commitments"
      weather="forecast"
    />,
  );
}

it("shows the morning cards when nothing is saved or the saved value is not an object", () => {
  localStorage.removeItem("personal-os:demo:today-cards:fresh-user");
  const { unmount } = renderDashboard("fresh-user");
  expect(screen.getByRole("region", { name: "Decisions" })).toBeVisible();
  expect(screen.getByRole("region", { name: "Money" })).toBeVisible();
  unmount();
  localStorage.setItem("personal-os:demo:today-cards:midnight-test", "5");
  renderDashboard();
  expect(screen.getByRole("region", { name: "Schedule" })).toBeVisible();
});

it("keeps a hidden pinned card's place and explains when every card is hidden", () => {
  const key = "personal-os:demo:today-cards:midnight-test";
  localStorage.setItem(key, JSON.stringify({ decisions: { visibility: "always", slot: 0 } }));
  const { container, unmount } = renderDashboard();
  expect(screen.queryByRole("region", { name: "Decisions" })).toBeNull();
  expect(container.querySelector(".demo-today-grid")?.firstElementChild).toHaveAttribute(
    "aria-hidden",
    "true",
  );
  expect(screen.getByRole("region", { name: "Schedule" })).toBeVisible();
  expect(
    screen.queryByText("Choose a card from the Cards menu to show it here."),
  ).not.toBeInTheDocument();
  unmount();
  localStorage.setItem(
    key,
    JSON.stringify(
      Object.fromEntries(
        ["decisions", "schedule", "tasks", "money"].map((id) => [id, { visibility: "always" }]),
      ),
    ),
  );
  renderDashboard();
  expect(screen.getByText("Choose a card from the Cards menu to show it here.")).toBeVisible();
  expect(screen.getAllByRole("region").map((region) => region.getAttribute("aria-label"))).toEqual([
    "Today cards",
  ]);
});
