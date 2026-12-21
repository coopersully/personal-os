import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { createApiClient } from "@personal-os/api-client";
import { registerObservationTools } from "./observations.js";

async function connect(fetch: typeof globalThis.fetch) {
  const api = createApiClient({ baseUrl: "https://api.example.test", token: "scoped", fetch });
  const server = new McpServer({ name: "observations", version: "1" });
  registerObservationTools(server, api);
  const client = new Client({ name: "observations-client", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return { client, server };
}

it("reads trackers and passes every requested tracker to history unchanged", async () => {
  const restricted = { coverage: "restricted", total: null, entries: [] };
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ trackers: [] }))
    .mockResolvedValueOnce(Response.json(restricted));
  const { client, server } = await connect(fetch);
  try {
    expect(
      (await client.callTool({ name: "list_trackers", arguments: {} })).structuredContent,
    ).toEqual({ result: { trackers: [] } });
    const first = "11111111-1111-4111-8111-111111111111";
    const second = "22222222-2222-4222-8222-222222222222";
    const history = await client.callTool({
      name: "list_observation_history",
      arguments: { trackerIds: [first, second], search: "walk" },
    });
    expect(history.isError).not.toBe(true);
    expect(history.structuredContent).toEqual({ result: restricted });
    expect(fetch.mock.calls[0]?.[0]).toBe("https://api.example.test/v1/trackers");
    expect(fetch.mock.calls[1]?.[0]).toBe(
      `https://api.example.test/v1/observations?trackerId=${first}&trackerId=${second}&search=walk`,
    );
    const tools = await client.listTools();
    expect(
      tools.tools.find((tool) => tool.name === "list_observation_history")?.description,
    ).toContain("never describe withheld or missing data as zero");
    expect(tools.tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
  } finally {
    await client.close();
    await server.close();
  }
});

it("rejects an empty tracker selection before calling the API", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const { client, server } = await connect(fetch);
  try {
    const output = await client.callTool({
      name: "list_observation_history",
      arguments: { trackerIds: [] },
    });
    expect(output.isError).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await client.close();
    await server.close();
  }
});
