import { expect, it, vi } from "vitest";
import { createCalendarApiClient } from "./calendar.js";

it("encodes an owner time check and forwards cancellation without requesting event details", async () => {
  const request = vi.fn(async () => ({ state: "unknown" }));
  const api = createCalendarApiClient(request as never);
  const controller = new AbortController();
  expect(
    await api.checkCalendarTime(
      { startsAt: "2026-12-09T17:00:00+01:00", endsAt: "2026-12-09T18:00:00+01:00" },
      controller.signal,
    ),
  ).toEqual({ state: "unknown" });
  const [path, init] = request.mock.calls[0] as unknown as [string, RequestInit];
  expect(new URL(path, "https://nohmi.invalid").searchParams.get("startsAt")).toBe(
    "2026-12-09T17:00:00+01:00",
  );
  expect(init.signal).toBe(controller.signal);
});

it.each([null, {}, { state: "clear" }, { state: true }])(
  "treats unrecognized time-check responses as unknown",
  async (response) => {
    const api = createCalendarApiClient(vi.fn(async () => response) as never);
    expect(
      await api.checkCalendarTime({
        startsAt: "2026-12-09T17:00:00Z",
        endsAt: "2026-12-09T18:00:00Z",
      }),
    ).toEqual({ state: "unknown" });
  },
);
