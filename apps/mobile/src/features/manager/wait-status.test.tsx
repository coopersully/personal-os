// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentWaitStatus } from "./wait-status";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  platform: { OS: "ios" },
  reduced: false,
  start: vi.fn(),
  stop: vi.fn(),
  setValue: vi.fn(),
  timing: vi.fn((_value: unknown, config: { toValue: number }) => config.toValue),
}));
vi.mock("react-native", () => ({
  Platform: h.platform,
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Text: ({ children }: PropsWithChildren) => <p>{children}</p>,
  Animated: {
    Value: class {
      setValue = h.setValue;
    },
    timing: h.timing,
    sequence: (steps: unknown[]) => steps,
    loop: () => ({ start: h.start, stop: h.stop }),
    View: ({ dataSet }: { dataSet?: Record<string, string> }) => (
      <span data-testid="pulse" data-agent-pulse={dataSet ? "" : undefined} />
    ),
  },
}));
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => h.reduced }));
vi.mock("../../theme", () => ({ useTheme: () => ({ information: "#06f", secondary: "#666" }) }));

beforeEach(() => {
  vi.clearAllMocks();
  h.platform.OS = "ios";
  h.reduced = false;
});
afterEach(cleanup);

it("pulses the native dot while queued and stops cleanly when the wait ends", () => {
  const view = render(<AgentWaitStatus thinking={false} nextCheck="Next check at 9:00" />);
  expect(screen.getByText("Queued for your agent")).toBeTruthy();
  expect(screen.getByText("Next check at 9:00")).toBeTruthy();
  expect(h.timing.mock.calls.map(([, config]) => config.toValue)).toEqual([0.35, 1]);
  expect(h.start).toHaveBeenCalledOnce();
  expect(screen.getByTestId("pulse").hasAttribute("data-agent-pulse")).toBe(false);
  view.unmount();
  expect(h.stop).toHaveBeenCalledOnce();
  expect(h.setValue).toHaveBeenCalledWith(1);
});

it("keeps the dot still when motion is reduced and leaves web to its CSS pulse", () => {
  h.reduced = true;
  const view = render(<AgentWaitStatus thinking nextCheck={null} />);
  expect(screen.getByText("Agent is thinking…")).toBeTruthy();
  expect(h.start).not.toHaveBeenCalled();
  view.unmount();
  h.reduced = false;
  h.platform.OS = "web";
  render(<AgentWaitStatus thinking nextCheck={null} />);
  expect(h.start).not.toHaveBeenCalled();
  expect(screen.getByTestId("pulse").hasAttribute("data-agent-pulse")).toBe(true);
});
