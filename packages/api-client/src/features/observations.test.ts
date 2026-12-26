import { createObservationsApiClient } from "./observations.js";

it("sends each tracker request to its own address", async () => {
  const request = vi.fn(async (_path: string, _init?: RequestInit) => ({}));
  const api = createObservationsApiClient(
    request as Parameters<typeof createObservationsApiClient>[0],
  );
  await api.listTrackers();
  await api.archiveTracker("a/b");
  await api.listObservationHistory({ trackerIds: ["one", "two"] });
  await api.listObservationHistory({ trackerIds: ["one"], search: "long run", view: "trash" });
  await api.moveTrackerSession("session", "pause", 3);
  await api.discardTrackerSession("session");
  expect(request.mock.calls).toEqual([
    ["/v1/trackers"],
    ["/v1/trackers/a%2Fb/archive", { method: "POST" }],
    ["/v1/observations?trackerId=one&trackerId=two"],
    ["/v1/observations?trackerId=one&search=long+run&view=trash"],
    [
      "/v1/tracker-sessions/session/pause",
      { method: "POST", body: JSON.stringify({ expectedRevision: 3 }) },
    ],
    ["/v1/tracker-sessions/session/discard", { method: "POST" }],
  ]);
});
