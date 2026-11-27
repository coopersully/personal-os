// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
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
