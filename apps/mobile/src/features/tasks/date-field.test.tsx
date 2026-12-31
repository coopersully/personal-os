// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DateField } from "./date-field.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ dismiss: vi.fn() }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Keyboard: { dismiss: h.dismiss },
}));
vi.mock("@expo/ui/community/datetime-picker", () => ({
  default: ({ mode }: { mode: string }) => <div data-testid={`${mode}-picker`} />,
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { planningTimezone: "America/New_York" } } }),
}));
afterEach(() => {
  cleanup();
  h.dismiss.mockClear();
});

it.each([
  [null, "Set date"],
  ["2026-10-01", "Date, Oct 1, 2026"],
])("puts the keyboard away before opening the calendar (%s)", (value, name) => {
  render(<DateField label="Date" dateOnly value={value} onChange={vi.fn()} />);
  expect(h.dismiss).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name }));
  expect(h.dismiss).toHaveBeenCalledOnce();
  expect(screen.getByTestId("date-picker")).toBeTruthy();
});

it("takes today when Done is pressed on an empty date, and leaves a set one alone", () => {
  vi.useFakeTimers({ now: new Date("2026-10-01T16:00:00Z"), toFake: ["Date"] });
  const change = vi.fn();
  const { rerender } = render(
    <DateField label="Date" dateOnly open value={null} onChange={change} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(change).toHaveBeenCalledExactlyOnceWith("2026-10-01");
  rerender(<DateField label="Date" dateOnly value="2026-10-04" onChange={change} />);
  fireEvent.click(screen.getByRole("button", { name: "Date, Oct 4, 2026" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(change).toHaveBeenCalledOnce();
  vi.useRealTimers();
});
