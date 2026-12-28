// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FocusPanel } from "./focus-panel";
import type { TaskFocusTimer } from "./task-focus";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  confirm: vi.fn(),
  start: vi.fn(),
  command: vi.fn(),
  replaceOther: vi.fn(),
  choose: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Text: ({
    accessibilityRole,
    accessibilityLabel,
    children,
  }: {
    accessibilityRole?: string;
    accessibilityLabel?: string;
    children: React.ReactNode;
  }) =>
    accessibilityRole === "timer" ? (
      <div role="timer" aria-label={accessibilityLabel}>
        {children}
      </div>
    ) : (
      <span>{children}</span>
    ),
}));
vi.mock("../../components/forms/form-rows", () => ({
  Actions: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("./task-focus", () => ({
  taskFocusPlanOptions: () => [{ id: "open", label: "No timer", plan: { workMinutes: null } }],
}));
vi.mock("./ui", () => ({
  confirm: h.confirm,
  Section: ({ title, children }: { title: string; children: React.ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
  Action: ({
    label,
    accessibilityLabel = label,
    disabled,
    onPress,
  }: {
    label: string;
    accessibilityLabel?: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button type="button" aria-label={accessibilityLabel} disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const minute = 60_000;
const running = {
  status: "running",
  phase: "work",
  remainingMs: 20 * minute,
  workMs: 5 * minute,
  breakMs: 2 * minute,
} as unknown as TaskFocusTimer;
const show = (
  timer: Partial<TaskFocusTimer> | null,
  { choosing = false, other = false, breaks = null as number | null } = {},
) => {
  cleanup();
  return render(
    <FocusPanel
      focus={{
        timer: timer && ({ ...running, ...timer } as TaskFocusTimer),
        snapshot: { breakMinutes: breaks },
        otherTaskInFocus: other,
        start: h.start,
        command: h.command,
        replaceOther: h.replaceOther,
      }}
      estimateMinutes={null}
      choosing={choosing}
      onChoose={h.choose}
      disabled={false}
    />,
  );
};
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const clock = () => screen.getByRole("timer").getAttribute("aria-label");
const buttons = () => screen.getAllByRole("button").map((button) => button.textContent);

it("shows nothing until a plan is asked for, then starts the one chosen", () => {
  expect(show(null).container).toBeEmptyDOMElement();
  show(null, { choosing: true });
  press("Not now");
  expect(h.choose).toHaveBeenLastCalledWith(false);
  expect(h.start).not.toHaveBeenCalled();
  press("No timer");
  expect(h.start).toHaveBeenCalledWith({ workMinutes: null });
  expect(h.confirm).not.toHaveBeenCalled();
});

it("asks before it ends the focus on another task", () => {
  show(null, { choosing: true, other: true });
  press("No timer");
  expect(h.start).not.toHaveBeenCalled();
  h.confirm.mock.calls[0]?.[2]();
  expect(h.replaceOther).toHaveBeenCalledOnce();
  expect(h.start).toHaveBeenCalledOnce();
});

it("counts down a plan and up an open session, and says when time is up", () => {
  show({});
  expect(clock()).toBe("Focusing, 20:00 left");
  show({ remainingMs: null });
  expect(clock()).toBe("Focusing, 5:00 so far");
  show({ status: "expired", remainingMs: 0 } as never);
  expect(clock()).toBe("Time's up, 5:00 so far");
  expect(buttons()).toEqual(["Stop"]);
  show({ status: "expired", phase: "break", remainingMs: 0 } as never);
  expect(clock()).toBe("Break's over, 2:00 so far");
});

it("offers only what the session can do now", () => {
  show({});
  expect(buttons()).toEqual(["Pause", "Interrupted", "Stop"]);
  press("Pause");
  press("Mark as interrupted");
  press("Stop");
  show({}, { breaks: 5 });
  press("Take a break");
  show({ phase: "break" } as never, { breaks: 5 });
  expect(clock()).toBe("On a break, 20:00 left");
  press("Back to work");
  show({ status: "paused" } as never, { breaks: 5 });
  expect(clock()).toMatch(/^Paused/);
  expect(buttons()).toEqual(["Resume", "Stop"]);
  press("Resume");
  show({ status: "interrupted" } as never);
  expect(clock()).toMatch(/^Interrupted/);
  expect(h.command.mock.calls.flat()).toEqual([
    "pause",
    "interrupt",
    "end",
    "start-break",
    "start-work",
    "resume",
  ]);
});
