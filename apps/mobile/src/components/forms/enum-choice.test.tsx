// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { fieldProblem, mountField, showInField } from "../feedback-store";
import { EnumChoice } from "./enum-choice";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../icons", () => ({ Icon: ({ name }: { name: string }) => <span data-icon={name} /> }));
vi.mock("../../theme", () => ({
  withAlpha: (color: string) => color,
  spacing: { md: 12, lg: 16, xl: 24 },
  radius: { panel: 16 },
  useTheme: () => ({ ink: "black", secondary: "gray", canvas: "white", surface: "white" }),
}));
afterEach(cleanup);
const options = [
  { label: "Compact", value: "compact" },
  { label: "Comfortable", value: "comfortable" },
];
it("opens a separate choice surface, updates its current value, and closes after selection", () => {
  const changed = vi.fn();
  function Preference() {
    const [value, setValue] = useState("compact");
    return (
      <EnumChoice
        label="List density"
        icon="views"
        value={value}
        options={options}
        onChange={(next) => {
          changed(next);
          setValue(next);
        }}
      />
    );
  }
  render(<Preference />);
  expect(screen.queryByRole("radio")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "List density, Compact" }));
  expect(screen.getByRole("radio", { name: "Compact" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "Comfortable" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith("comfortable");
  expect(screen.getByRole("button", { name: "List density, Comfortable" })).toBeVisible();
  expect(screen.queryByRole("radio")).toBeNull();
});
it("cancel and reselecting the current option never mutate the setting; disabled cannot open", () => {
  const changed = vi.fn();
  const { rerender } = render(
    <EnumChoice label="List density" value="compact" options={options} onChange={changed} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "List density, Compact" }));
  fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "List density, Compact" }));
  fireEvent.click(screen.getByRole("radio", { name: "Compact" }));
  expect(changed).not.toHaveBeenCalled();
  rerender(
    <EnumChoice
      label="List density"
      value="compact"
      options={options}
      onChange={changed}
      disabled
    />,
  );
  expect(screen.getByRole("button", { name: "List density, Compact" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "List density, Compact" }));
  expect(screen.queryByRole("radio")).toBeNull();
});

it("shows both of two fixed values in the row, and one tap changes it", () => {
  const changed = vi.fn();
  const pair = { label: "Order", value: "compact", options, onChange: changed, pair: true };
  const { rerender } = render(<EnumChoice {...pair} />);
  expect(screen.getByRole("radiogroup", { name: "Order" })).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("radio", { name: "Compact" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "Compact" }));
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "Comfortable" }));
  expect(changed).toHaveBeenCalledExactlyOnceWith("comfortable");
  rerender(<EnumChoice {...pair} label="Density" disabled />);
  expect(screen.getByRole("radio", { name: "Comfortable" })).toBeDisabled();
});

it("takes back what the form said was wrong when one of a pair is chosen", () => {
  const unmount = mountField("Amount");
  showInField("Amount", "Enter an amount.");
  render(
    <EnumChoice
      label="Order"
      value={options[0]?.value ?? ""}
      options={options}
      onChange={() => {}}
      pair
    />,
  );
  fireEvent.click(screen.getByRole("radio", { checked: false }));
  expect(fieldProblem("Amount")).toBeUndefined();
  unmount();
});
