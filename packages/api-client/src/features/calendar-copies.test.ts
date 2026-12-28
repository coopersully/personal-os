import { expect, it, vi } from "vitest";
import { createCalendarApiClient } from "./calendar.js";

it("reads the copies folded into a range of events", async () => {
  const copies = [{ eventId: "event-1", copies: [{ id: "event-2" }] }];
  const request = vi.fn(async () => ({ copies }));
  const api = createCalendarApiClient(request as never);
  expect(
    await api.listEventCopies({ from: "2026-12-22T05:00:00Z", to: "2026-12-23T05:00:00Z" }),
  ).toEqual(copies);
  expect(request).toHaveBeenCalledWith(
    "/v1/events/copies?from=2026-12-22T05%3A00%3A00Z&to=2026-12-23T05%3A00%3A00Z",
  );
});
