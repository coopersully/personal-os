// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PlanningPicker } from "./planning-picker.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => import("../../../test/native"));
afterEach(cleanup);

function Picker({
  mode,
  start,
  onChange,
  disabled,
}: {
  mode: "date" | "time";
  start: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(start);
  return (
    <PlanningPicker
      label="Starts"
      mode={mode}
      value={value}
      timeZone="America/New_York"
      {...(disabled ? { disabled } : {})}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}
const field = () => screen.getByLabelText<HTMLInputElement>("Starts");
const type = (value: string) => fireEvent.change(field(), { target: { value } });

it("picks a day with the browser's calendar", () => {
  const change = vi.fn();
  render(<Picker mode="date" start="2026-12-25" onChange={change} />);
  expect(field().type).toBe("date");
  type("2026-12-28");
  expect(change).toHaveBeenLastCalledWith("2026-12-28");
  // An event must not jump to the year 2 while 2027 is being typed.
  type("0002-12-28");
  expect(change).toHaveBeenCalledOnce();
  expect(field().value).toBe("0002-12-28");
  type("2027-12-28");
  expect(change).toHaveBeenLastCalledWith("2027-12-28");
  type("");
  expect(change).toHaveBeenLastCalledWith("");
});

it("empties a day left half typed, since it counts as empty", () => {
  render(<Picker mode="date" start="" onChange={vi.fn()} />);
  const typed = field();
  fireEvent.blur(typed);
  expect(field()).toBe(typed);
  Object.defineProperty(typed, "validity", { value: { badInput: true } });
  fireEvent.blur(typed);
  expect(field()).not.toBe(typed);
});

it("picks a time, and nothing while the form is locked", () => {
  const change = vi.fn();
  const view = render(<Picker mode="time" start="" onChange={change} />);
  expect(field().type).toBe("time");
  type("07:30");
  expect(change).toHaveBeenCalledExactlyOnceWith("07:30");
  view.rerender(<Picker mode="time" start="" onChange={change} disabled />);
  expect(field().disabled).toBe(true);
});
