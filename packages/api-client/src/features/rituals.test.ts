import { createRitualsApiClient } from "./rituals.js";

it("routes ritual operations through the authenticated transport and encodes path segments", async () => {
  const request = vi.fn().mockResolvedValue({});
  const api = createRitualsApiClient(request);
  await api.getCurrentRitual();
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/current");
  await api.listRitualHistory("2026-09-29T12:00:00Z");
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/history?cursor=2026-09-29T12%3A00%3A00Z");
  await api.deleteRitualData("../night");
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/..%2Fnight/data", { method: "DELETE" });
  await api.exportRitualData();
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/export");
});

it("sends explicit completion and encoded responses through the transport", async () => {
  const request = vi.fn().mockResolvedValue({});
  const api = createRitualsApiClient(request);
  const mutation = {
    requestId: crypto.randomUUID(),
    deviceId: "desktop",
    expectedRevision: 2,
    observedAt: "2026-09-29T12:00:00Z",
  };
  const completion = { ...mutation, kind: "complete" as const };
  await api.recordRitualAction("occurrence/one", completion);
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/occurrences/occurrence%2Fone/actions", {
    method: "POST",
    body: JSON.stringify(completion),
  });
  const response = { ...mutation, value: "06:30", submitted: true };
  await api.saveRitualResponse("occurrence/one", "wake/time", response);
  expect(request).toHaveBeenLastCalledWith(
    "/v1/rituals/occurrences/occurrence%2Fone/responses/wake%2Ftime",
    { method: "PUT", body: JSON.stringify(response) },
  );
  const definition = {
    requestId: mutation.requestId,
    deviceId: "desktop",
    expectedRevision: 0,
    owner: "today" as const,
    template: "morning" as const,
    title: "Morning",
    enabled: true,
    time: "06:00",
    timeZone: "UTC",
    steps: [{ id: "wake", label: "Wake time", kind: "time" as const }],
  };
  const id = "6f1d1c2e-1b7a-4f55-9b5c-2d7a3b8c9e10";
  await api.saveRitual(id, definition);
  expect(request).toHaveBeenLastCalledWith(`/v1/rituals/${id}`, {
    method: "PUT",
    body: JSON.stringify(definition),
  });
  await api.listRituals();
  expect(request).toHaveBeenLastCalledWith("/v1/rituals");
  await api.listRitualHistory();
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/history");
  await api.listRitualHistory(undefined, { ritualId: id, dateFrom: "2026-09-29" });
  expect(request).toHaveBeenLastCalledWith(
    `/v1/rituals/history?ritualId=${id}&dateFrom=2026-09-29`,
  );
});

it("omits absent and empty history filters", async () => {
  const request = vi.fn().mockResolvedValue({});
  const api = createRitualsApiClient(request);
  await api.listRitualHistory(undefined, { ritualId: undefined, dateFrom: "", dateTo: undefined });
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/history");
  await api.listRitualHistory("next", { ritualId: undefined, dateFrom: "2026-09-29" });
  expect(request).toHaveBeenLastCalledWith("/v1/rituals/history?dateFrom=2026-09-29&cursor=next");
});

it("sends server-side history search, filtering, sorting and page size", async () => {
  const request = vi.fn().mockResolvedValue({ items: [], total: 0, nextCursor: null });
  const api = createRitualsApiClient(request);
  await api.listRitualHistory(undefined, {
    status: "completed",
    search: "quiet walk",
    sort: "oldest",
    limit: 10,
  });
  expect(request).toHaveBeenCalledWith(
    "/v1/rituals/history?status=completed&search=quiet+walk&sort=oldest&limit=10",
  );
});
