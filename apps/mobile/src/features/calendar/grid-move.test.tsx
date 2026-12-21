// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { CalendarEvent } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useEventWrites } from "./data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(() => "toast-1"),
  dismiss: vi.fn(),
  api: { updateEvent: vi.fn(), listEvents: vi.fn() },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner-a", planningTimezone: "UTC" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: h.success, loading: h.loading, dismiss: h.dismiss },
}));

const planning = {
  id: "planning",
  attendees: [],
  sourceCalendarIds: ["work"],
  title: "Planning",
  startsAt: "2026-11-17T15:00:00.000Z",
  endsAt: "2026-11-17T16:00:00.000Z",
  allDay: false,
  provider: "local",
  calendarId: "work",
  recurrence: [],
  blocks: [],
  blockSourceEventId: null,
  updatedAt: "2026-11-12T10:00:00.000Z",
} as unknown as CalendarEvent;
const moved = { startsAt: "2026-11-18T15:00:00.000Z", endsAt: "2026-11-18T16:00:00.000Z" };

let cache: QueryClient;
let writes: ReturnType<typeof useEventWrites>;
function Probe() {
  writes = useEventWrites();
  return null;
}
beforeEach(() => {
  for (const mock of [h.error, h.success, h.dismiss, h.api.updateEvent, h.api.listEvents])
    mock.mockReset();
  h.loading.mockReset().mockReturnValue("toast-1");
  h.api.listEvents.mockResolvedValue([]);
  cache = new QueryClient();
  render(
    <QueryClientProvider client={cache}>
      <Probe />
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

it("moves on the dragged revision and moves back from the toast's Undo", async () => {
  h.api.updateEvent.mockResolvedValueOnce({
    ...planning,
    ...moved,
    updatedAt: "2026-11-17T12:00:00.000Z",
  });
  let result: Awaited<ReturnType<typeof writes.move>> | undefined;
  await act(async () => {
    result = await writes.move(planning, moved);
  });
  expect(result?.ok).toBe(true);
  expect(h.loading).toHaveBeenCalledWith("Moving event…");
  expect(h.api.updateEvent).toHaveBeenCalledWith("planning", {
    ...moved,
    expectedUpdatedAt: "2026-11-12T10:00:00.000Z",
    expectedBlockUpdatedAtById: {},
  });
  expect(h.success).toHaveBeenCalledWith("Event moved", {
    id: "toast-1",
    duration: 10_000,
    action: { label: "Undo", onClick: expect.any(Function) },
  });
  h.api.updateEvent.mockResolvedValueOnce(planning);
  h.loading.mockReturnValueOnce("toast-2");
  const undo = h.success.mock.calls[0]?.[1].action.onClick as () => void;
  await act(async () => {
    undo();
    undo();
  });
  expect(h.api.updateEvent).toHaveBeenCalledTimes(2);
  expect(h.api.updateEvent).toHaveBeenLastCalledWith("planning", {
    startsAt: planning.startsAt,
    endsAt: planning.endsAt,
    expectedUpdatedAt: "2026-11-17T12:00:00.000Z",
    expectedBlockUpdatedAtById: {},
  });
  expect(h.success).toHaveBeenLastCalledWith("Event moved back", { id: "toast-2" });
});

it.each(["move", "resize", "undo move", "undo resize"])(
  "reports a refused %s once even when the background read fails",
  async (action) => {
    const resizing = action.endsWith("resize");
    const times = resizing
      ? { startsAt: planning.startsAt, endsAt: "2026-11-17T16:15:00.000Z" }
      : moved;
    const undone = vi.fn();
    let undo: (() => void) | undefined;
    if (action.startsWith("undo")) {
      h.api.updateEvent.mockResolvedValueOnce({
        ...planning,
        ...times,
        updatedAt: "2026-11-17T12:00:00.000Z",
      });
      await act(async () => {
        await writes.move(planning, times, undone);
      });
      undo = h.success.mock.calls[0]?.[1].action.onClick;
      expect(undo).toBeTypeOf("function");
      h.success.mockClear();
      h.loading.mockClear().mockReturnValueOnce("toast-2");
    }
    const offline = new Error("Offline during refresh");
    h.api.listEvents.mockRejectedValueOnce(offline);
    const observer = new QueryObserver(cache, {
      queryKey: ["calendar", "owner-a", 1, "events"],
      initialData: [planning],
      queryFn: () => h.api.listEvents(),
      staleTime: Infinity,
      retry: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      h.api.updateEvent.mockRejectedValueOnce(
        new ApiClientError({ code: "conflict", message: "changed", status: 409 }),
      );
      await act(async () => {
        if (undo) undo();
        else expect(await writes.move(planning, times)).toEqual({ ok: false, reason: "conflict" });
      });
      await vi.waitFor(() => expect(observer.getCurrentResult().error).toBe(offline));
      if (undo) expect(undone).toHaveBeenCalledWith({ ok: false, reason: "conflict" });
      expect(h.api.listEvents).toHaveBeenCalledTimes(1);
      expect(h.loading).toHaveBeenCalledTimes(1);
      expect(h.error).toHaveBeenCalledTimes(1);
      const message = resizing
        ? "This event changed elsewhere, so its duration wasn’t changed."
        : "This event changed elsewhere, so it wasn’t moved.";
      expect(h.error).toHaveBeenCalledWith(message, { id: undo ? "toast-2" : "toast-1" });
      expect(h.success).not.toHaveBeenCalled();
      expect(screen.queryByText(message)).toBeNull();
    } finally {
      unsubscribe();
    }
  },
);

it("does not claim an unconfirmed move happened", async () => {
  h.api.updateEvent.mockRejectedValueOnce(new TypeError("Network request failed"));
  await act(async () => {
    await writes.move(planning, moved);
  });
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t confirm the event moved. Check your calendar before moving it again.",
    { id: "toast-1" },
  );
});

it("queues an Undo pressed while another move is in flight instead of dropping it", async () => {
  const review = { ...planning, id: "review", title: "Review" } as CalendarEvent;
  h.api.updateEvent.mockResolvedValueOnce({
    ...planning,
    ...moved,
    updatedAt: "2026-11-17T12:00:00.000Z",
  });
  await act(async () => {
    await writes.move(planning, moved);
  });
  const undoA = h.success.mock.calls[0]?.[1].action.onClick as () => void;
  let finishB: (value: CalendarEvent) => void = () => {};
  h.api.updateEvent.mockImplementationOnce(
    () =>
      new Promise<CalendarEvent>((resolve) => {
        finishB = resolve;
      }),
  );
  h.api.updateEvent.mockResolvedValueOnce(planning);
  const undone = vi.fn();
  let moveB: Promise<unknown> = Promise.resolve();
  await act(async () => {
    moveB = writes.move(review, moved, undone);
    undoA();
  });
  // B is still in flight, so A's Undo waits rather than being refused as busy.
  expect(h.api.updateEvent).toHaveBeenCalledTimes(2);
  await act(async () => {
    finishB({ ...review, ...moved });
    await moveB;
  });
  await vi.waitFor(() => expect(h.api.updateEvent).toHaveBeenCalledTimes(3));
  expect(h.api.updateEvent).toHaveBeenLastCalledWith("planning", {
    startsAt: planning.startsAt,
    endsAt: planning.endsAt,
    expectedUpdatedAt: "2026-11-17T12:00:00.000Z",
    expectedBlockUpdatedAtById: {},
  });
  await vi.waitFor(() =>
    expect(h.success).toHaveBeenLastCalledWith("Event moved back", { id: "toast-1" }),
  );
});

it("tells the caller how the move's Undo settled", async () => {
  h.api.updateEvent.mockResolvedValueOnce({ ...planning, ...moved });
  const undone = vi.fn();
  await act(async () => {
    await writes.move(planning, moved, undone);
  });
  h.api.updateEvent.mockResolvedValueOnce(planning);
  const undo = h.success.mock.calls[0]?.[1].action.onClick as () => void;
  await act(async () => {
    undo();
  });
  await vi.waitFor(() => expect(undone).toHaveBeenCalledWith({ ok: true, value: planning }));
});

it("confirms duration changes and faithful Undo using their own revisions", async () => {
  const resized = { startsAt: planning.startsAt, endsAt: "2026-11-17T16:15:00.000Z" };
  h.api.updateEvent.mockResolvedValueOnce({
    ...planning,
    ...resized,
    updatedAt: "2026-11-17T12:00:00.000Z",
  });
  await act(async () => {
    await writes.move(planning, resized);
  });
  expect(h.loading).toHaveBeenCalledWith("Changing duration…");
  expect(h.api.updateEvent).toHaveBeenCalledWith(planning.id, {
    ...resized,
    expectedUpdatedAt: planning.updatedAt,
    expectedBlockUpdatedAtById: {},
  });
  expect(h.success).toHaveBeenCalledWith(
    "Duration changed",
    expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }),
  );
  h.api.updateEvent.mockResolvedValueOnce(planning);
  await act(async () => {
    h.success.mock.calls[0]?.[1].action.onClick();
  });
  expect(h.api.updateEvent).toHaveBeenLastCalledWith(planning.id, {
    startsAt: planning.startsAt,
    endsAt: planning.endsAt,
    expectedUpdatedAt: "2026-11-17T12:00:00.000Z",
    expectedBlockUpdatedAtById: {},
  });
  expect(h.success).toHaveBeenLastCalledWith("Duration restored", expect.anything());
});

it.each([
  { blocks: [{ calendarId: "provider" }] },
  { attendees: [{ email: "guest@example.test" }] },
  { sourceCalendarIds: ["work", "other"] },
  { blocks: undefined },
])("refuses linked or unknown resize metadata without a write", async (change) => {
  await act(async () => {
    await writes.move({ ...planning, ...change } as CalendarEvent, {
      startsAt: planning.startsAt,
      endsAt: "2026-11-17T16:15:00.000Z",
    });
  });
  expect(h.api.updateEvent).not.toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith(
    "Resize in the editor. Linked calendars and guests need explicit review.",
    expect.anything(),
  );
});

it.each([
  { blocks: [{ calendarId: "new-mirror" }] },
  { attendees: [{ email: "guest@example.test" }] },
  { sourceCalendarIds: undefined },
])(
  "withholds duration Undo when confirmed result adds or omits relationship authority",
  async (change) => {
    const resized = { startsAt: planning.startsAt, endsAt: "2026-11-17T16:15:00.000Z" };
    h.api.updateEvent.mockResolvedValue({ ...planning, ...resized, ...change });
    await act(async () => {
      await writes.move(planning, resized);
    });
    expect(h.success).toHaveBeenCalledWith("Duration changed", { id: "toast-1" });
    expect(h.success.mock.calls[0]?.[1]).not.toHaveProperty("action");
  },
);
