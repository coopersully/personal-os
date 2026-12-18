import { createApiClient } from "../client.js";

it("reads and saves the Finance agent's steps on one path", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementation(async () => Response.json({ version: 1 }));
  const api = createApiClient({ baseUrl: "https://example.test", token: "fixture", fetch });
  await api.getFinanceAgentSteps();
  const input = { expectedVersion: 0, overlay: { defaults: [], added: [] } };
  await api.updateFinanceAgentSteps(input);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "https://example.test/v1/finances/agent-steps",
    "https://example.test/v1/finances/agent-steps",
  ]);
  expect(fetch.mock.calls[1]?.[1]?.method).toBe("PUT");
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual(input);
});
