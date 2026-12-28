import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

it("lets an agent narrow the activity log the way the app does", async () => {
  const listActivityPage = vi.fn(async (_query: Record<string, unknown>) => ({
    events: [],
    nextCursor: null,
  }));
  const server = createPersonalOsMcpServer({
    api: { listActivityPage } as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(["audit:read"]),
    timeZone: "UTC",
  });
  const client = new Client({ name: "list-activity-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const call = (args: Record<string, unknown>) =>
      client.callTool({ name: "list_activity", arguments: args });
    expect((await call({ actor: "agent", changes: true })).isError).not.toBe(true);
    expect((await call({ cursor: "older" })).isError).not.toBe(true);
    expect(listActivityPage.mock.calls.map(([query]) => query)).toEqual([
      { actor: "agent", changes: true, limit: 50 },
      { cursor: "older", limit: 50 },
    ]);
  } finally {
    await client.close();
    await server.close();
  }
});
