// @vitest-environment jsdom
import type { Calendar } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { type PropsWithChildren, StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useCalendarSetApply } from "./calendar-set-data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  owner: "owner-a",
  epoch: 1,
  apply: vi.fn(),
  list: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));
vi.mock("./data", () => ({
  useCalendarScope: () => ({
    owner: h.owner,
    epoch: h.epoch,
    api: { applyCalendarSelection: h.apply, listCalendars: h.list },
  }),
}));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({
    loading: () => "toast",
    success: (detail: unknown) => h.success(title, detail),
    error: (detail: unknown) => h.error(title, detail),
  }),
  dismissToast: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.owner = "owner-a";
  h.epoch = 1;
});
const records = [
  { id: "a", isSelected: true },
  { id: "b", isSelected: false },
] as Calendar[];
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["settings", "owner-a", 1, "calendar-sources"], records);
  const wrapper = ({ children }: PropsWithChildren) => (
    <StrictMode>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </StrictMode>
  );
  return { ...renderHook(useCalendarSetApply, { wrapper }), client };
}
it("applies one atomic snapshot despite repeated clicks", async () => {
  const deferred = Promise.withResolvers<Calendar[]>();
  h.apply.mockReturnValue(deferred.promise);
  const read = mount();
  let first!: Promise<boolean>;
  let second!: Promise<boolean>;
  act(() => {
    first = read.result.current.apply(records, ["b"]);
    second = read.result.current.apply(records, ["b"]);
  });
  expect(h.apply).toHaveBeenCalledOnce();
  expect(await second).toBe(false);
  await act(async () => {
    deferred.resolve(records.map((row) => ({ ...row, isSelected: row.id === "b" })));
    await first;
  });
  expect(h.apply).toHaveBeenCalledWith({
    expected: [
      { id: "a", isSelected: true },
      { id: "b", isSelected: false },
    ],
    selectedIds: ["b"],
  });
  // A saved tap stays silent.
  expect(h.success).not.toHaveBeenCalled();
  read.client.clear();
});
it("reconciles an uncertain write by reading without retrying or claiming unchanged", async () => {
  h.apply.mockRejectedValue(new Error("response lost"));
  const latest = records.map((row) => ({ ...row, isSelected: row.id === "b" }));
  h.list.mockResolvedValue(latest);
  const read = mount();
  await act(async () => {
    await read.result.current.apply(records, ["b"]);
  });
  expect(read.client.getQueryData(["settings", "owner-a", 1, "calendar-sources"])).toEqual(latest);
  expect(h.apply).toHaveBeenCalledOnce();
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t confirm which calendars are shown.",
    expect.anything(),
  );
  read.client.clear();
});

it("suppresses old-owner completion even across asynchronous cache cancellation", async () => {
  h.apply.mockResolvedValue(records);
  const read = mount();
  const cancelled = Promise.withResolvers<void>();
  vi.spyOn(read.client, "cancelQueries").mockReturnValue(cancelled.promise);
  let result!: Promise<boolean>;
  act(() => {
    result = read.result.current.apply(records, ["b"]);
  });
  await act(async () => {
    await Promise.resolve();
  });
  h.owner = "owner-b";
  h.epoch = 2;
  read.rerender();
  await act(async () => {
    cancelled.resolve();
    await result;
  });
  expect(h.success).not.toHaveBeenCalled();
  expect(read.client.getQueryData(["settings", "owner-b", 2, "calendar-sources"])).toBeUndefined();
  expect(read.client.getQueryData(["settings", "owner-a", 1, "calendar-sources"])).toEqual(records);
  read.client.clear();
});

it.each(["apply", "reload", "lost acknowledgment"])(
  "retires owner display details on %s while preserving draft and occupancy",
  async (mode) => {
    const read = mount();
    const prefix = ["calendar", "owner-a", 1];
    const secret = {
      id: "private",
      calendarId: "a",
      title: "Secret",
      location: "Private address",
      conferenceUrl: "https://private.example.test",
    };
    read.client.setQueryData([...prefix, "events", "day"], [secret]);
    read.client.setQueryData([...prefix, "events", "week"], [secret]);
    read.client.setQueryData([...prefix, "today"], {
      nextEvent: secret,
      freeTime: { complete: false },
    });
    read.client.setQueryData([...prefix, "event", "private"], secret);
    read.client.setQueryData([...prefix, "time-check"], { status: "busy" });
    read.client.setQueryData(["calendar", "other", 1, "events"], [secret]);
    const latest = records.map((row) => ({ ...row, isSelected: row.id === "b" }));
    h.apply.mockResolvedValue(latest);
    h.list.mockResolvedValue(latest);
    if (mode === "lost acknowledgment") h.apply.mockRejectedValue(new Error("lost"));
    await act(async () => {
      if (mode === "reload") await read.result.current.reload();
      else await read.result.current.apply(records, ["b"]);
    });
    expect(read.client.getQueryData([...prefix, "events", "day"])).toBeUndefined();
    expect(read.client.getQueryData([...prefix, "events", "week"])).toBeUndefined();
    expect(read.client.getQueryData([...prefix, "today"])).toBeUndefined();
    expect(read.client.getQueryData([...prefix, "event", "private"])).toEqual(secret);
    expect(read.client.getQueryData([...prefix, "time-check"])).toEqual({ status: "busy" });
    expect(read.client.getQueryData(["calendar", "other", 1, "events"])).toEqual([secret]);
    read.client.clear();
  },
);

const key = ["settings", "owner-a", 1, "calendar-sources"];
const signOut = (read: ReturnType<typeof mount>) => {
  h.owner = "owner-b";
  h.epoch = 2;
  read.rerender();
};

it("does nothing while signed out", async () => {
  h.owner = "";
  const read = mount();
  await act(async () => {
    expect(await read.result.current.apply(records, ["b"])).toBe(false);
    expect(await read.result.current.reload()).toBeNull();
  });
  expect(h.apply).not.toHaveBeenCalled();
  expect(h.list).not.toHaveBeenCalled();
  read.client.clear();
});

it("reloads once however often it is asked, and says when it couldn’t", async () => {
  h.list.mockResolvedValueOnce(records).mockRejectedValueOnce(new Error("offline"));
  const read = mount();
  await act(async () => {
    const first = read.result.current.reload();
    expect(read.result.current.isPending()).toBe(true);
    expect(await read.result.current.reload()).toBeNull();
    expect(await first).toEqual(records);
  });
  expect(h.list).toHaveBeenCalledOnce();
  expect(h.success).toHaveBeenCalledWith("Calendars reloaded", { id: "toast" });
  await act(async () => {
    expect(await read.result.current.reload()).toBeNull();
  });
  expect(h.error).toHaveBeenCalledWith("Couldn’t reload calendars.", { id: "toast" });
  read.client.clear();
});

it("makes calendars retryable when neither the save nor the check after it got through", async () => {
  h.apply.mockRejectedValue(new Error("response lost"));
  h.list.mockRejectedValue(new Error("offline"));
  const read = mount();
  await act(async () => {
    expect(await read.result.current.apply(records, ["b"])).toBe(false);
  });
  expect(read.client.getQueryState(key)?.status).toBe("error");
  expect(read.client.getQueryData(key)).toEqual(records);
  expect(h.error).toHaveBeenCalledOnce();
  read.client.clear();
});

// Another account can sign in at any wait; the first one's answer then changes and says nothing.
it.each([
  ["reload", "its read", "list", true],
  ["reload", "a failed read", "list", false],
  ["apply", "its save", "apply", true],
  ["apply", "a failed save", "apply", false],
] as const)("drops a %s when the account changes during %s", async (action, _when, call, ok) => {
  const waiting = Promise.withResolvers<Calendar[]>();
  h[call].mockReturnValue(waiting.promise);
  const read = mount();
  let result!: Promise<unknown>;
  act(() => {
    result =
      action === "reload"
        ? read.result.current.reload()
        : read.result.current.apply(records, ["b"]);
  });
  signOut(read);
  await act(async () => {
    if (ok) waiting.resolve([]);
    else waiting.reject(new Error("offline"));
    expect(await result).toBe(action === "reload" ? null : false);
  });
  expect(read.client.getQueryData(key)).toEqual(records);
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
  read.client.clear();
});

it.each([
  ["reload", true, 1],
  ["reload", true, 2],
  ["apply", true, 2],
  ["apply", false, 1],
  ["apply", false, 2],
  ["apply", false, 3],
] as const)(
  "drops a %s (saved: %s) when the account changes at cache wait %i",
  async (action, ok, wait) => {
    h.list.mockResolvedValue([]);
    if (ok) h.apply.mockResolvedValue([]);
    else h.apply.mockRejectedValue(new Error("response lost"));
    const read = mount();
    let waits = 0;
    const reached = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    vi.spyOn(read.client, "cancelQueries").mockImplementation(async () => {
      waits += 1;
      if (waits !== wait) return;
      reached.resolve();
      await held.promise;
    });
    let result!: Promise<unknown>;
    await act(async () => {
      result =
        action === "reload"
          ? read.result.current.reload()
          : read.result.current.apply(records, ["b"]);
      await reached.promise;
    });
    signOut(read);
    await act(async () => {
      held.resolve();
      expect(await result).toBe(action === "reload" ? null : false);
    });
    expect(waits).toBe(wait);
    expect(read.client.getQueryData(key)).toEqual(records);
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    read.client.clear();
  },
);

it("drops a check after a lost save when the account changes while it is read", async () => {
  h.apply.mockRejectedValue(new Error("response lost"));
  const waiting = Promise.withResolvers<Calendar[]>();
  h.list.mockReturnValue(waiting.promise);
  const read = mount();
  let result!: Promise<boolean>;
  await act(async () => {
    result = read.result.current.apply(records, ["b"]);
    await vi.waitFor(() => expect(h.list).toHaveBeenCalled());
  });
  signOut(read);
  await act(async () => {
    waiting.reject(new Error("offline"));
    expect(await result).toBe(false);
  });
  expect(read.client.getQueryState(key)?.status).toBe("success");
  expect(h.error).not.toHaveBeenCalled();
  read.client.clear();
});
