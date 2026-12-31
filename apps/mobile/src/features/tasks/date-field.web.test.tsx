// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DateField } from "./date-field.web";

const toastError = vi.hoisted(() => vi.fn());
vi.unmock("../../components/action-toast");
vi.mock("sonner-native", () => ({ toast: { error: toastError } }));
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

it("keeps a skipped Berlin time editable without submitting the previous deadline", () => {
  h.user = { planningTimezone: "Europe/Berlin" };
  const change = vi.fn(),
    validity = vi.fn();
  render(
    <DateField
      label="Due by"
      value="2027-03-27T01:30:00Z"
      onChange={change}
      onValidityChange={validity}
    />,
  );
  const field = screen.getByLabelText("Due by");
  pick("Due by", "2027-03-28T02:30");
  fireEvent.blur(field);
  expect(field).toHaveValue("2027-03-28T02:30");
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByText(/The clock skips that time/)).toBeVisible();
  expect(toastError).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  expect(validity).toHaveBeenLastCalledWith(false);
  pick("Due by", "2027-03-28T03:30");
  expect(validity).toHaveBeenLastCalledWith(true);
  expect(screen.queryByText(/The clock skips that time/)).toBeNull();
  expect(change).toHaveBeenCalledExactlyOnceWith("2027-03-28T01:30:00.000Z");
});

it("reverts a skipped live filter on blur and reflects Reset", () => {
  const onChange = vi.fn();
  const filter = (value: string | null) => (
    <DateField label="Due after" value={value} onChange={onChange} />
  );
  const { rerender } = render(filter("2027-03-14T06:30:00Z"));
  pick("Due after", "2027-03-14T02:30");
  const field = screen.getByLabelText("Due after");
  expect(field).toHaveAttribute("aria-invalid", "true");
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.blur(field);
  expect(field).toHaveValue("2027-03-14T01:30");
  expect(field).not.toHaveAttribute("aria-invalid");
  rerender(filter(null));
  expect(field).toHaveValue("");
  expect(screen.queryByText(/The clock skips that time/)).toBeNull();
});

it("ends the choice on Return, Escape and leaving, only where that is asked for", () => {
  const close = vi.fn();
  const field = (more: object) => (
    <DateField
      label="Day"
      dateOnly
      value="2026-12-15"
      onChange={vi.fn()}
      onClose={close}
      {...more}
    />
  );
  const view = render(field({}));
  fireEvent.blur(screen.getByLabelText("Day"));
  fireEvent.keyDown(screen.getByLabelText("Day"), { key: "Enter" });
  expect(close).not.toHaveBeenCalled();
  view.unmount();
  render(field({ leaves: true, bare: true }));
  const day = screen.getByLabelText("Day");
  expect(day).toHaveFocus();
  expect(screen.queryByText("Day")).toBeNull();
  for (const key of ["a", "Enter", "Escape"]) fireEvent.keyDown(day, { key });
  fireEvent.blur(day);
  expect(close).toHaveBeenCalledTimes(3);
});
