// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DateField } from "./date-field.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
const h = vi.hoisted(() => ({ user: { planningTimezone: "America/New_York" } as object | null }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ state: { user: h.user } }) }));
afterEach(() => {
  cleanup();
  h.user = { planningTimezone: "America/New_York" };
});
const pick = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("shows and saves a date and time in the planning time zone", () => {
  const change = vi.fn();
  render(<DateField label="Due by" value="2026-12-15T14:05:00.000Z" onChange={change} />);
  expect(screen.getByLabelText("Due by")).toHaveValue("2026-12-15T09:05");
  pick("Due by", "2026-07-04T17:30");
  expect(change).toHaveBeenLastCalledWith("2026-07-04T21:30:00.000Z");
  pick("Due by", "");
  expect(change).toHaveBeenLastCalledWith(null);
});

it("keeps a date without a time as the day it names", () => {
  const change = vi.fn();
  render(<DateField label="Target date" dateOnly value="2026-12-15" onChange={change} />);
  expect(screen.getByLabelText("Target date")).toHaveValue("2026-12-15");
  pick("Target date", "2027-01-02");
  expect(change).toHaveBeenCalledExactlyOnceWith("2027-01-02");
});

it("reports nothing until the year is typed, so no screen reads half a date", () => {
  const change = vi.fn();
  render(<DateField label="Due by" value={null} onChange={change} />);
  const field = screen.getByLabelText("Due by");
  expect(field).toHaveValue("");
  for (const year of ["0002", "0020", "0202"]) {
    pick("Due by", `${year}-12-31T09:00`);
    expect(field).toHaveValue(`${year}-12-31T09:00`);
  }
  expect(change).not.toHaveBeenCalled();
  pick("Due by", "2026-12-31T09:00");
  expect(change).toHaveBeenCalledExactlyOnceWith("2026-12-31T14:00:00.000Z");
  // Leaving a year unfinished puts the saved date back.
  pick("Due by", "0020-12-31T09:00");
  fireEvent.blur(field);
  expect(field).toHaveValue("");
});

it("empties a date left without its time, since nothing was saved for it", () => {
  render(<DateField label="Due by" value={null} onChange={vi.fn()} />);
  const typed = screen.getByLabelText("Due by");
  fireEvent.blur(typed);
  expect(screen.getByLabelText("Due by")).toBe(typed);
  // The browser shows "12/31/2026, --:--" here and reports an empty value.
  Object.defineProperty(typed, "validity", { value: { badInput: true } });
  fireEvent.blur(typed);
  expect(screen.getByLabelText("Due by")).not.toBe(typed);
});

it("waits for the planning time zone", () => {
  h.user = null;
  render(<DateField label="Due by" value={null} onChange={vi.fn()} />);
  expect(screen.queryByLabelText("Due by")).toBeNull();
});
