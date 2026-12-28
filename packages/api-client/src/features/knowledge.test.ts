import { createKnowledgeApiClient } from "./knowledge.js";

const id = "11111111-1111-4111-8111-111111111111";
const merge = { mergeId: id, from: "money", into: "finances", undoneAt: null };

it("routes tag index, merge and unmerge through the authenticated transport", async () => {
  const request = vi.fn().mockResolvedValue({ tags: [], aliases: [] });
  const api = createKnowledgeApiClient(request);
  expect(await api.listKnowledgeTags()).toEqual({ tags: [], aliases: [] });
  expect(request).toHaveBeenLastCalledWith("/v1/knowledge/tags");
  await api.listKnowledgeTags({ limit: 5 });
  expect(request).toHaveBeenLastCalledWith("/v1/knowledge/tags?limit=5");

  request.mockResolvedValue(merge);
  const input = { from: "Money", into: "finances", mutationKey: id };
  expect(await api.mergeKnowledgeTags(input)).toEqual(merge);
  expect(request).toHaveBeenLastCalledWith("/v1/knowledge/tags/merge", {
    method: "POST",
    body: JSON.stringify(input),
  });
  const undo = { mergeId: id, mutationKey: id };
  expect(await api.unmergeKnowledgeTags(undo)).toEqual(merge);
  expect(request).toHaveBeenLastCalledWith("/v1/knowledge/tags/unmerge", {
    method: "POST",
    body: JSON.stringify(undo),
  });
});

it("forwards history and export cursors only when the caller supplies them", async () => {
  const failure = new Error("stop after request");
  const request = vi.fn().mockRejectedValue(failure);
  const api = createKnowledgeApiClient(request);
  await expect(api.getKnowledgeHistory({ recordId: id } as never)).rejects.toBe(failure);
  await expect(
    api.getKnowledgeHistory({ recordId: id, purpose: "audit", cursor: "next" } as never),
  ).rejects.toBe(failure);
  await expect(api.exportKnowledge({ cursor: "page 2" })).rejects.toBe(failure);
  expect(request.mock.calls.map(([path]) => path)).toEqual([
    `/v1/knowledge/${id}/history`,
    `/v1/knowledge/${id}/history?purpose=audit&cursor=next`,
    "/v1/knowledge/export?cursor=page+2",
  ]);
});

it("loads a validated dream review page through authenticated transport", async () => {
  const page = { schemaVersion: 1, items: [], state: "available", epoch: 0, nextCursor: null };
  const request = vi.fn().mockResolvedValue(page);
  expect(await createKnowledgeApiClient(request).dreamMemories({ limit: 3 })).toEqual(page);
  expect(request).toHaveBeenCalledWith("/v1/knowledge/dream", {
    method: "POST",
    body: JSON.stringify({ limit: 3 }),
  });
});

it("reads the overview and one memory's usage", async () => {
  const overview = {
    total: 0,
    newThisWeek: 0,
    sensitive: 0,
    clusters: [],
    memories: [],
    questions: [],
    questionCount: 0,
  };
  const usage = {
    surfaced30d: 1,
    applied30d: 1,
    appliedLifetime: 4,
    staleApplied30d: 0,
    corrected30d: 0,
    lastAppliedAt: null,
    purposes30d: ["planning"],
  };
  const request = vi.fn().mockResolvedValueOnce(overview).mockResolvedValueOnce(usage);
  const api = createKnowledgeApiClient(request);
  expect(await api.getKnowledgeOverview()).toEqual(overview);
  expect(await api.getKnowledgeUsage(id)).toEqual(usage);
  expect(request.mock.calls).toEqual([["/v1/knowledge/overview"], [`/v1/knowledge/${id}/usage`]]);
});
