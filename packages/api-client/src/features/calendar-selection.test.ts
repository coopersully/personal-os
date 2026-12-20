import { expect, it, vi } from "vitest";
import { createCalendarApiClient } from "./calendar.js";

it("applies one guarded calendar set and returns its authoritative inventory", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const input = { expected: [{ id, isSelected: true }], selectedIds: [] };
  const calendars = [{ id, isSelected: false }];
  const request = vi.fn(async () => ({ calendars }));
  const client = createCalendarApiClient(request as never);
  expect(await client.applyCalendarSelection(input)).toEqual(calendars);
  expect(request).toHaveBeenCalledExactlyOnceWith("/v1/calendars/selection", {
    method: "PUT",
    body: JSON.stringify(input),
  });
});
