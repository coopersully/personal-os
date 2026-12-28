import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

describe("merge_finance_merchants", () => {
  it("is marked destructive, because the merged merchant is deleted for good", async () => {
    const server = createPersonalOsMcpServer({
      api: {} as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read", "finances:write"]),
      timeZone: "UTC",
    });
    const client = new Client({ name: "finance-merchants-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const { tools } = await client.listTools();
      const merge = tools.find((tool) => tool.name === "merge_finance_merchants");
      expect(merge?.annotations?.destructiveHint).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("list_finance_merchants", () => {
  it("says when the list may have been cut off", async () => {
    const server = createPersonalOsMcpServer({
      api: {
        listFinanceMerchants: vi.fn(async (limit: number) =>
          Array.from({ length: Math.min(limit, 3) }, (_, index) => ({ id: String(index) })),
        ),
      } as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read"]),
      timeZone: "UTC",
    });
    const client = new Client({ name: "finance-merchants-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const headline = async (limit: number) => {
      const response = await client.callTool({
        name: "list_finance_merchants",
        arguments: { limit },
      });
      return (response.structuredContent as { communication: { headline: string } }).communication
        .headline;
    };
    try {
      expect(await headline(2)).toBe(
        "The 2 most recently changed merchants loaded. There may be more.",
      );
      expect(await headline(50)).toBe("All merchants loaded.");
    } finally {
      await client.close();
      await server.close();
    }
  });
});
