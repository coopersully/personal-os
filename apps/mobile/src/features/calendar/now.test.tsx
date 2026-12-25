// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShownPage } from "../../navigation/shown";
import { useNow } from "./data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../../components/action-toast", () => ({ actionToast: vi.fn(), dismissToast: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-25T15:00:00Z") });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Clock() {
  return <p>{useNow(60_000).toISOString().slice(11, 16)}</p>;
}
const page = (shown: boolean) => (
  <ShownPage shown={shown}>
    <Clock />
  </ShownPage>
);

it("stops the clock on a page nobody is looking at, and catches up when it is opened", () => {
  const { rerender } = render(page(true));
  act(() => void vi.advanceTimersByTime(60_000));
  expect(screen.getByText("15:01")).toBeInTheDocument();
  rerender(page(false));
  act(() => void vi.advanceTimersByTime(300_000));
  expect(screen.getByText("15:01")).toBeInTheDocument();
  rerender(page(true));
  act(() => void vi.advanceTimersByTime(0));
  expect(screen.getByText("15:06")).toBeInTheDocument();
});
