import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { accessScopeSchema } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

describe("tool descriptions", () => {
  it("name only tools that exist when they send an agent to another tool", async () => {
    const server = createPersonalOsMcpServer({
      api: {} as PersonalOsApiClient,
      includeCompatibilityTools: true,
      scopes: new Set(accessScopeSchema.options),
      timeZone: "UTC",
    });
    const client = new Client({ name: "tool-references", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const { tools } = await client.listTools();
      const names = new Set(tools.map((tool) => tool.name));
      const missing = tools.flatMap((tool) =>
        [...(tool.description ?? "").matchAll(/\b(?:get|list|search)_[a-z_]+\b/g)]
          .filter(([reference]) => !names.has(reference))
          .map(([reference]) => `${tool.name}: ${reference}`),
      );
      expect(missing).toEqual([]);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
