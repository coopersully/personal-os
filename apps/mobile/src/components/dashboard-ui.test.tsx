// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CardOptions, Collapsible } from "./dashboard-ui";

const h = vi.hoisted(() => ({
  timing: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
  initial: vi.fn<() => Promise<boolean>>(),
  change: (_value: boolean) => {},
  remove: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("./row-actions", () => ({ RowActions: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    Modal: native.View,
    Animated: {
      View: native.View,
      Value: class {
        interpolate() {
          return 0;
        }
      },
      timing: h.timing,
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: h.initial,
      addEventListener: (_name: string, change: typeof h.change) => {
        h.change = change;
        return { remove: h.remove };
      },
    },
  };
});
afterEach(cleanup);
it("uses the live reduced motion setting even if the initial read arrives late", async () => {
  let resolve!: (value: boolean) => void;
  h.initial.mockReturnValueOnce(
    new Promise<boolean>((done) => {
      resolve = done;
    }),
  );
  const view = render(<Collapsible expanded={false} />);
  expect(h.timing).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ duration: 0 }),
  );
  act(() => h.change(true));
  await act(async () => resolve(false));
  view.rerender(<Collapsible expanded />);
  expect(h.timing).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ toValue: 1, duration: 0 }),
  );
  act(() => h.change(false));
  view.rerender(<Collapsible expanded={false} />);
  expect(h.timing).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ toValue: 0, duration: 140 }),
  );
  view.unmount();
  expect(h.remove).toHaveBeenCalledOnce();
});
it("names the close action for the open sheet", () => {
  const close = vi.fn();
  render(<CardOptions title="Spending" close={close} />);
  fireEvent.click(screen.getByRole("button", { name: "Close Spending" }));
  expect(close).toHaveBeenCalledOnce();
});
