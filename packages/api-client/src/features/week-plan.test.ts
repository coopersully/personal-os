import { expect, it, vi } from "vitest";
import { createApiClient } from "../client.js";

it("reads, prepares, skips and switches the week plan", async () => {
  const plan = { weekOf: "2026-03-02", revision: 0 };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json(plan));
  const api = createApiClient({ baseUrl: "https://example.test", token: "test-token", fetch });
  expect(await api.getWeekPlan()).toEqual(plan);
  await api.getWeekPlan("2026-03-02");
  await api.prepareWeekPlan({ weekOf: "2026-03-02", expectedRevision: 0 });
  await api.skipWeekPlan({ weekOf: "2026-03-02", expectedRevision: 1, skipped: true });
  await api.setWeekPlanAutomatic(false);
  const root = "https://example.test/v1/today/week-plan";
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET", init?.body])).toEqual([
    [root, "GET", undefined],
    [`${root}?weekOf=2026-03-02`, "GET", undefined],
    [`${root}/prepare`, "POST", '{"weekOf":"2026-03-02","expectedRevision":0}'],
    [`${root}/skip`, "POST", '{"weekOf":"2026-03-02","expectedRevision":1,"skipped":true}'],
    [`${root}/automatic`, "PATCH", '{"automatic":false}'],
  ]);
});
