// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { readMemory, useMemoryResource } from "./authority";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("sonner-native", () => ({ toast: {} }));

it("a_refresh_replaced_by_a_newer_read_fails_silently", async () => {
  let fail!: (error: Error) => void;
  const load = vi
    .fn<(signal: AbortSignal) => Promise<string | undefined>>()
    .mockResolvedValueOnce("first")
    .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    .mockResolvedValueOnce("newer");
  const { result } = renderHook(() => useMemoryResource(load));
  await act(async () => {});
  expect(result.current.value).toBe("first");
  let stale!: Promise<unknown>;
  act(() => {
    stale = result.current.refresh();
  });
  await act(async () => {
    await result.current.refresh();
  });
  fail(new Error("offline"));
  await expect(stale).resolves.toBeUndefined();
  expect(result.current.value).toBe("newer");
  // A refresh that is still current reports its failure to the caller.
  load.mockRejectedValueOnce(new Error("offline"));
  await act(async () => {
    await expect(result.current.refresh()).rejects.toThrow("offline");
  });
  expect(result.current.value).toBe("newer");
});

it("a_refresh_that_replaces_the_first_load_and_fails_offers_a_retry", async () => {
  let fail!: (error: Error) => void;
  const load = vi
    .fn<(signal: AbortSignal) => Promise<string | undefined>>()
    .mockReturnValueOnce(new Promise(() => {}))
    .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  const { result } = renderHook(() => useMemoryResource(load));
  expect(result.current.loading).toBe(true);
  let refreshed!: Promise<unknown>;
  act(() => {
    refreshed = result.current.refresh();
  });
  await act(async () => {
    fail(new Error("offline"));
    await expect(refreshed).rejects.toThrow("offline");
  });
  // Nothing was ever shown, so the failure leaves Retry rather than a spinner.
  expect(result.current).toMatchObject({ loading: false, failed: true });
});

function memoryAccess({ live = true, accepts = true, recovers = false } = {}) {
  return {
    capture: () => () => live,
    observe: vi.fn(() => accepts),
    recover: vi.fn(() => recovers),
  } as unknown as Parameters<typeof readMemory>[0] & {
    observe: ReturnType<typeof vi.fn>;
    recover: ReturnType<typeof vi.fn>;
  };
}

it("a_private_read_returns_only_a_current_accepted_page", async () => {
  const page = { epoch: 4, items: ["memory"] };
  const signal = new AbortController().signal;
  const access = memoryAccess();
  await expect(
    readMemory(access, signal, async () => page, { epoch: (value) => value.epoch }),
  ).resolves.toBe(page);
  expect(access.observe).toHaveBeenCalledWith({ epoch: 4 });
  // A page from an older authority epoch is never shown.
  await expect(
    readMemory(memoryAccess({ accepts: false }), signal, async () => page, {
      epoch: (value) => value.epoch,
    }),
  ).resolves.toBeUndefined();
  // A read whose screen moved on, or was cancelled, is dropped.
  await expect(
    readMemory(memoryAccess({ live: false }), signal, async () => page),
  ).resolves.toBeUndefined();
  const cancelled = new AbortController();
  cancelled.abort();
  await expect(readMemory(memoryAccess(), cancelled.signal, async () => page)).resolves.toBe(
    undefined,
  );
});

it("a_private_read_failure_is_recovered_dropped_or_reported", async () => {
  const signal = new AbortController().signal;
  const failure = new Error("Forbidden");
  const fail = async () => {
    throw failure;
  };
  const recovering = memoryAccess({ recovers: true });
  await expect(readMemory(recovering, signal, fail, { cursor: true })).resolves.toBeUndefined();
  expect(recovering.recover).toHaveBeenCalledWith(failure, true);
  const stale = memoryAccess({ live: false });
  await expect(readMemory(stale, signal, fail)).resolves.toBeUndefined();
  expect(stale.recover).not.toHaveBeenCalled();
  await expect(readMemory(memoryAccess(), signal, fail)).rejects.toBe(failure);
});
