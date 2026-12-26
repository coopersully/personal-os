import { createCalendarAgentApiClient } from "./calendar-agent.js";

it("reads the newest chat first, then the page before a message", async () => {
  const request = vi.fn(async (_path: string, _init?: RequestInit) => ({}));
  const api = createCalendarAgentApiClient(
    request as Parameters<typeof createCalendarAgentApiClient>[0],
  );
  await api.getCalendarChat();
  await api.getCalendarChat("a b");
  await api.cancelCalendarAgent("host/1", 2);
  await api.undoCalendarAgentEvent("event");
  expect(request.mock.calls).toEqual([
    ["/v1/calendar/chat"],
    ["/v1/calendar/chat?before=a%20b"],
    [
      "/v1/calendar/agent/hosts/host%2F1/cancel",
      { method: "POST", body: JSON.stringify({ expectedVersion: 2 }) },
    ],
    ["/v1/calendar/agent/events/event/undo", { method: "POST", body: "{}" }],
  ]);
});
