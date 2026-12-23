// @vitest-environment jsdom
import type { TrackedHabit } from "@personal-os/domain";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ habits: undefined as unknown, navigate: vi.fn(), os: "ios" }));
vi.mock("expo-router", () => ({ router: { navigate: h.navigate } }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: {
    get OS() {
      return h.os;
    },
  },
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/forms/form-rows", () => ({
  NavigationRow: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("./ui", () => ({ Group: ({ children }: { children: unknown }) => children }));
vi.mock("./habit-data", () => ({ useHabits: () => ({ data: h.habits }) }));

import { BackToBrowse } from "./back-to-browse";
import { HabitsLeft, habitsLeft } from "./habits-left";

const habit = (name: string, change: object = {}, entries: unknown[] = []) =>
  ({
    name,
    archived: false,
    paused: false,
    daysPerWeek: 3,
    week: {
      completed: 1,
      days: [
        { state: "today", entries },
        { state: "upcoming", entries: [] },
      ],
    },
    ...change,
  }) as unknown as TrackedHabit;

it("counts only habits that still want a day this week and have none logged today", () => {
  expect(
    habitsLeft([
      habit("Read"),
      habit("Logged", {}, [{}]),
      habit("Met", { daysPerWeek: 1 }),
      habit("Paused", { paused: true }),
      habit("Archived", { archived: true }),
      habit("No day yet", { week: { completed: 0, days: [] } }),
    ]).map(({ name }) => name),
  ).toEqual(["Read"]);
});

it("opens Habits from To-do and disappears when nothing is left", () => {
  h.habits = undefined;
  const view = render(<HabitsLeft />);
  expect(screen.queryByRole("button")).toBeNull();
  h.habits = { habits: [habit("Read")] };
  view.rerender(<HabitsLeft />);
  expect(screen.getByRole("button")).toHaveTextContent("Habit left today: Read");
  h.habits = { habits: [habit("Read"), habit("Walk")] };
  view.rerender(<HabitsLeft />);
  fireEvent.click(screen.getByRole("button", { name: "2 habits left today" }));
  expect(h.navigate).toHaveBeenCalledWith("/tasks/habits");
});

it("leads back to Browse on iPhone only", () => {
  const view = render(<BackToBrowse />);
  fireEvent.click(screen.getByRole("button", { name: "Back to Browse" }));
  expect(h.navigate).toHaveBeenLastCalledWith("/tasks/views");
  h.os = "web";
  view.rerender(<BackToBrowse />);
  expect(screen.queryByRole("button")).toBeNull();
});
