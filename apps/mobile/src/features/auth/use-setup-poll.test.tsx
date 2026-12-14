// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSetupPoll } from "./use-setup-poll";

const app = vi.hoisted(() => ({
  currentState: "active",
  addEventListener: vi.fn((_event: string, _listener: (state: string) => void) => ({
    remove: vi.fn(),
  })),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(process.cwd() + "/package.json")("react");
});
vi.mock("react-native", () => ({ AppState: app }));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return { useFocusEffect: (callback: () => void) => useEffect(callback, [callback]) };
});
afterEach(() => {
  vi.useRealTimers();
  app.currentState = "active";
  vi.clearAllMocks();
});

it("pauses in the background, checks on return and stops when verification resolves", async () => {
  vi.useFakeTimers();
  const check = vi.fn().mockResolvedValue({ isError: false });
  const { rerender, unmount } = renderHook(({ pending }) => useSetupPoll(pending, check), {
    initialProps: { pending: true },
  });
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(check).toHaveBeenCalledTimes(2);
  const change = app.addEventListener.mock.calls[0]![1];
  app.currentState = "background";
  change("background");
  await act(() => vi.advanceTimersByTimeAsync(20000));
  expect(check).toHaveBeenCalledTimes(2);
  app.currentState = "active";
  change("active");
  expect(check).toHaveBeenCalledTimes(3);
  rerender({ pending: false });
  await act(() => vi.advanceTimersByTimeAsync(20000));
  expect(check).toHaveBeenCalledTimes(3);
  unmount();
});
it("waits for slow requests and backs off after a failed read", async () => {
  vi.useFakeTimers();
  let finish!: (value: { isError: boolean }) => void;
  const check = vi.fn(
    () =>
      new Promise<{ isError: boolean }>((resolve) => {
        finish = resolve;
      }),
  );
  const { unmount } = renderHook(() => useSetupPoll(true, check));
  await act(() => vi.advanceTimersByTimeAsync(15000));
  expect(check).toHaveBeenCalledTimes(1);
  finish({ isError: true });
  await act(() => vi.advanceTimersByTimeAsync(9999));
  expect(check).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(check).toHaveBeenCalledTimes(2);
  unmount();
});
