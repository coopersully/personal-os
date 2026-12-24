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
  ["2026-10-01", "Date, 2026-10-01"],
])("puts the keyboard away before opening the calendar (%s)", (value, name) => {
  render(<DateField label="Date" dateOnly value={value} onChange={vi.fn()} />);
  expect(h.dismiss).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name }));
  expect(h.dismiss).toHaveBeenCalledOnce();
  expect(screen.getByTestId("date-picker")).toBeTruthy();
});
