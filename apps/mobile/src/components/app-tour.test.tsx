// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  stored: null as string | null,
  fail: false,
  writes: [] as string[],
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => {
    if (h.fail) throw new Error("locked");
    return h.stored;
  },
  setItemAsync: async (_key: string, value: string) => {
    h.writes.push(value);
  },
}));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return { ...native, Platform: { OS: "ios" } };
});
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => true }));
vi.mock("../theme", () => ({
  useTheme: () => ({ ink: "#000", secondary: "#666", line: "#ddd", dark: false }),
}));
vi.mock("./icons", () => ({ Icon: () => null }));

import { endTour, resetAppTour, TourCard, tourSteps, tourUsed, useAppTour } from "./app-tour";

function Probe() {
  const step = useAppTour();
  return step === null ? <p>no tour</p> : <TourCard index={step} accent="#00f" />;
}

beforeEach(() => {
  resetAppTour();
  h.stored = null;
  h.fail = false;
  h.writes = [];
});
afterEach(cleanup);

it("walks a first sign-in through every step with Back and Next, then never again", async () => {
  render(<Probe />);
  await act(async () => {});
  expect(screen.getByText(tourSteps[0]!.title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Previous tip" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
  expect(screen.getByText(tourSteps[1]!.title)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Previous tip" }));
  expect(screen.getByText(tourSteps[0]!.title)).toBeTruthy();
  for (let i = 1; i < tourSteps.length; i++)
    fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
  expect(screen.getByText(tourSteps.at(-1)!.title)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Finish the tour" }));
  expect(screen.getByText("no tour")).toBeTruthy();
  expect(h.writes).toEqual(["done"]);
});
it("ends every remaining step at once from the close button", async () => {
  render(<Probe />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Next tip" }));
  fireEvent.click(screen.getByRole("button", { name: "End the tour" }));
  expect(screen.getByText("no tour")).toBeTruthy();
  expect(h.writes).toEqual(["done"]);
  act(() => endTour());
  expect(h.writes).toHaveLength(1);
});
it("moves on only when the control the current step points at is used", async () => {
  render(<Probe />);
  await act(async () => {});
  act(() => tourUsed("account"));
  expect(screen.getByText(tourSteps[0]!.title)).toBeTruthy();
  act(() => tourUsed("switcher"));
  expect(screen.getByText(tourSteps[1]!.title)).toBeTruthy();
});
it("stays away once finished, and when its storage cannot be read", async () => {
  h.stored = "done";
  const first = render(<Probe />);
  await act(async () => {});
  expect(screen.getByText("no tour")).toBeTruthy();
  first.unmount();
  resetAppTour();
  h.stored = null;
  h.fail = true;
  render(<Probe />);
  await act(async () => {});
  expect(screen.getByText("no tour")).toBeTruthy();
});
