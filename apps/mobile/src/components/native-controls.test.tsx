// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Fragment, type ReactNode, useState } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { DateField } from "../features/tasks/date-field.ios";
import { AppToaster } from "./app-toaster";
import { EditorClose } from "./editor-close";
import { Icon } from "./icons";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => {
  // Metro asset references are opaque handles. Keep application asset selection real.
  vi.stubGlobal("require", (path: string) => path);
  return {
    dark: false,
    path: "/tasks",
    timezone: "America/New_York" as string | undefined,
    toaster: {} as Record<string, unknown>,
    change: vi.fn(),
  };
});
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  Platform: { OS: "ios" },
  useColorScheme: () => (h.dark ? "dark" : "light"),
  Image: ({ source, style }: { source: string; style: { tintColor: string } }) => (
    <img alt="App icon" src={source} data-tint={style.tintColor} />
  ),
}));
vi.mock("../features/auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({ state: { user: { planningTimezone: h.timezone } } }),
}));
vi.mock("expo-router", () => ({ usePathname: () => h.path }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 40, bottom: 20 }),
}));
vi.mock("react-native-screens", () => ({ FullWindowOverlay: () => null }));
vi.mock("react-native-svg", () => import("../../test/svg"));
vi.mock("sonner-native", () => ({
  toast: { dismiss: () => {} },
  Toaster: (props: Record<string, unknown>) => {
    h.toaster = props;
    return (
      <div data-testid="toaster">
        {Object.entries(props.icons as Record<string, ReactNode>).map(([name, icon]) => (
          <Fragment key={name}>{icon}</Fragment>
        ))}
      </div>
    );
  },
}));
vi.mock("@expo/ui/community/datetime-picker", () => ({
  default: ({
    value,
    mode,
    timeZoneName,
    accentColor,
    onChange,
  }: {
    value: Date;
    mode: string;
    timeZoneName: string;
    accentColor: string;
    onChange: (event: object, date?: Date) => void;
  }) => (
    <div>
      <input
        aria-label={`Native ${mode}`}
        data-timezone={timeZoneName}
        data-accent={accentColor}
        value={value.toISOString()}
        onChange={(event) => onChange({}, new Date(event.target.value))}
      />
      <button type="button" onClick={() => onChange({})}>
        Dismiss {mode} picker
      </button>
    </div>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  h.dark = false;
  h.path = "/tasks";
  h.timezone = "America/New_York";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
afterAll(() => vi.unstubAllGlobals());
function DateForm({
  initial = null,
  dateOnly = false,
  due = true,
}: {
  initial?: string | null;
  dateOnly?: boolean;
  due?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <DateField
      label="Due date"
      value={value}
      dateOnly={dateOnly}
      due={due}
      onChange={(next) => {
        h.change(next);
        setValue(next);
      }}
    />
  );
}
it("opens an unset native picker without dirtying the form and supports date/time changes", () => {
  render(<DateForm />);
  fireEvent.click(screen.getByRole("button", { name: "Set due date" }));
  expect(h.change).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Native date")).toHaveAttribute("data-timezone", "America/New_York");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss date picker" }));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss time picker" }));
  expect(h.change).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Native date"), {
    target: { value: "2026-11-08T14:00:00.000Z" },
  });
  fireEvent.change(screen.getByLabelText("Native time"), {
    target: { value: "2026-11-08T15:30:00.000Z" },
  });
  expect(h.change).toHaveBeenLastCalledWith("2026-11-08T15:30:00.000Z");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByLabelText("Native date")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Due date, / }));
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(h.change).toHaveBeenLastCalledWith(null);
  fireEvent.click(screen.getByRole("button", { name: "Set due date" }));
  h.change.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(h.change).not.toHaveBeenCalled();
});
it("marks an past due date in its collapsed and expanded controls and reschedules relative to today", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-06T17:00:00Z"));
  render(<DateForm initial="2026-11-01T12:00:00Z" />);
  expect(screen.getByText("Due date · Past due")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Due date, past due/ }));
  expect(screen.getByText("Due date · Past due")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Tomorrow, 9 AM" }));
  expect(h.change).toHaveBeenLastCalledWith("2026-11-07T14:00:00.000Z");
  fireEvent.click(screen.getByRole("button", { name: /Due date, / }));
  fireEvent.click(screen.getByRole("button", { name: "In 1 week, 9 AM" }));
  expect(h.change).toHaveBeenLastCalledWith("2026-11-13T14:00:00.000Z");
  fireEvent.click(screen.getByRole("button", { name: /Due date, / }));
  fireEvent.click(screen.getByRole("button", { name: "In 1 hour" }));
  expect(h.change).toHaveBeenLastCalledWith("2026-11-06T18:00:00.000Z");
  act(() => vi.advanceTimersByTime(3700000));
  expect(screen.getByRole("button", { name: /Due date, past due/ })).toBeVisible();
});
it("keeps date-only values in the user timezone with no time control", () => {
  render(<DateForm initial="2026-11-06" dateOnly due={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Due date, Nov 6, 2026" }));
  expect(screen.queryByLabelText("Native time")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Native date"), {
    target: { value: "2026-11-07T02:00:00Z" },
  });
  expect(h.change).toHaveBeenLastCalledWith("2026-11-06");
  expect(screen.queryByRole("button", { name: "In 1 hour" })).not.toBeInTheDocument();
});
it("does not invent a timezone before the account is available", () => {
  h.timezone = undefined;
  const { container } = render(<DateForm />);
  expect(container).toBeEmptyDOMElement();
});
it("preserves native close accessibility and the disabled state", () => {
  const press = vi.fn();
  const { rerender } = render(<EditorClose label="Close" onPress={press} />);
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(press).toHaveBeenCalledOnce();
  rerender(<EditorClose label="Cancel" disabled onPress={press} />);
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
});
it("selects filled icons when available and keeps unsupported glyphs as outlines", () => {
  const { rerender } = render(<Icon name="tasks" filled color="purple" />);
  expect(screen.getByRole("img")).toHaveAttribute(
    "src",
    expect.stringContaining("TaskSquareFilled.png"),
  );
  rerender(<Icon name="chevron" filled color="red" size={24} />);
  expect(screen.getByRole("img")).toHaveAttribute(
    "src",
    expect.stringContaining("ChevronRight.png"),
  );
  expect(screen.getByRole("img")).toHaveAttribute("data-tint", "red");
});
it("hosts one high-contrast notice at a time, only on the active screen layer", () => {
  const { rerender } = render(<AppToaster />);
  expect(h.toaster).toMatchObject({
    visibleToasts: 1,
    fullWindowOverlay: true,
    closeButton: false,
    theme: "dark",
  });
  h.path = "/task-editor";
  rerender(<AppToaster />);
  expect(screen.queryByTestId("toaster")).not.toBeInTheDocument();
  h.dark = true;
  rerender(<AppToaster editor />);
  expect(h.toaster).toMatchObject({ fullWindowOverlay: false, theme: "light" });
  expect(screen.getByTestId("toaster")).toBeVisible();
  h.path = "/finance-transaction-edit";
  rerender(<AppToaster />);
  expect(screen.queryByTestId("toaster")).not.toBeInTheDocument();
  rerender(<AppToaster editor />);
  expect(screen.getByTestId("toaster")).toBeVisible();
  expect(h.toaster).toMatchObject({ fullWindowOverlay: true });
  h.path = "/tasks";
  rerender(<AppToaster editor />);
  expect(screen.queryByTestId("toaster")).not.toBeInTheDocument();
});
