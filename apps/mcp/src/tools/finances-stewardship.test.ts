import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { registerFinanceStewardshipTools } from "./finances-stewardship.js";

const accountId = "11111111-1111-4111-8111-111111111111";

async function connect() {
  const api = {
    getFinanceOverview: vi.fn(async () => ({ scope: "current" })),
    getFinanceOverviewForMonth: vi.fn(async () => ({ scope: "month" })),
    getFinanceOverviewForAccounts: vi.fn(async () => ({ scope: "accounts" })),
  };
  const server = new McpServer({ name: "finance-overview", version: "1" });
  registerFinanceStewardshipTools(server, api as unknown as PersonalOsApiClient);
  const client = new Client({ name: "test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    api,
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("Finance overview MCP tool", () => {
  it("routes the overview to the month or account-scoped read that matches the input", async () => {
    const { api, client, close } = await connect();
    try {
      const month = await client.callTool({
        name: "get_finance_overview",
        arguments: { month: "2026-11" },
      });
      expect(month.structuredContent).toEqual({ result: { scope: "month" } });
      expect(api.getFinanceOverviewForMonth).toHaveBeenCalledWith("2026-11");

      const accounts = await client.callTool({
        name: "get_finance_overview",
        arguments: { month: "2026-11", accountIds: [accountId] },
      });
      expect(accounts.structuredContent).toEqual({ result: { scope: "accounts" } });
      expect(api.getFinanceOverviewForAccounts).toHaveBeenCalledWith("2026-11", [accountId]);
      expect(api.getFinanceOverview).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });

  it("rejects account filtering without a month before calling the API", async () => {
    const { api, client, close } = await connect();
    try {
      const result = await client.callTool({
        name: "get_finance_overview",
        arguments: { accountIds: [accountId] },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toContain("Account filtering requires month.");
      expect(api.getFinanceOverviewForAccounts).not.toHaveBeenCalled();
      expect(api.getFinanceOverview).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });
});
