// @vitest-environment jsdom
/** On a 320px phone a date used to squeeze "Reserved time" to one letter a line. */
import { render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { DateField } from "./date-field.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => {
  const flat = (style: unknown): object =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : ((style || {}) as object);
  const Box = ({ children, style }: PropsWithChildren<{ style?: unknown }>) => (
    <div data-style={JSON.stringify(flat(style))}>{children}</div>
  );
  return { ...(await import("../../../test/native")), View: Box, Text: Box };
});
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { planningTimezone: "America/New_York" } } }),
}));
const styleOf = (element: HTMLElement | null) => JSON.parse(element?.dataset.style ?? "{}");

it.each([false, true])(
  "moves the date under a label it leaves no room for (day only: %s)",
  (day) => {
    render(<DateField label={`Reserved ${day}`} value={null} dateOnly={day} onChange={vi.fn()} />);
    const label = screen.getByText(`Reserved ${day}`);
    // The label is as wide as its words, and the row wraps when the two don't fit side by side.
    expect(styleOf(label)).toMatchObject({ flex: 0, flexGrow: 1, flexBasis: "auto" });
    expect(styleOf(label.parentElement)).toMatchObject({ flexWrap: "wrap" });
    expect(screen.getByLabelText(`Reserved ${day}`).style.marginLeft).toBe("auto");
  },
);
