// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { CalendarEvent } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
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
  render(
    <QueryClientProvider client={new QueryClient()}>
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

it("reports a move refused by a newer change without overwriting it or offering Undo", async () => {
  h.api.updateEvent.mockRejectedValueOnce(
    new ApiClientError({ code: "conflict", message: "changed", status: 409 }),
  );
  let result: Awaited<ReturnType<typeof writes.move>> | undefined;
  await act(async () => {
    result = await writes.move(planning, moved);
  });
  expect(result).toEqual({ ok: false, reason: "conflict" });
  expect(h.error).toHaveBeenCalledWith(
    "This event changed elsewhere, so it wasn’t moved. The latest is shown now.",
    { id: "toast-1" },
  );
  expect(h.success).not.toHaveBeenCalled();
});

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
