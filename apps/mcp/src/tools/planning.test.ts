import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const id = "11111111-1111-4111-8111-111111111111";

async function connect(api: Record<string, unknown>, scopes: AccessScope[]) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(scopes),
    timeZone: "UTC",
  });
  const client = new Client({ name: "planning-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("create_goal", () => {
  it("passes on the id a retry needs to find the goal it already made", async () => {
    const createGoal = vi.fn(async (input: object) => input);
    const { client, close } = await connect({ createGoal }, ["goals:read", "goals:write"]);
    try {
      const response = await client.callTool({
        name: "create_goal",
        arguments: { id, title: "Run a half marathon" },
      });
      expect(response.isError).not.toBe(true);
      expect(createGoal).toHaveBeenCalledWith(
        expect.objectContaining({ id, title: "Run a half marathon" }),
      );
    } finally {
      await close();
    }
  });
});
