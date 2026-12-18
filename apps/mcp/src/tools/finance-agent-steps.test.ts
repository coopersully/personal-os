import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { registerFinanceTools } from "./finances.js";

it("reads the Finance agent's steps read-only, exactly as the API returns them", async () => {
  const steps = { version: 3, steps: [{ id: "chat", locked: true }] };
  const api = { getFinanceAgentSteps: vi.fn(async () => steps) };
  const server = new McpServer({ name: "steps", version: "1" });
  registerFinanceTools(server, api as unknown as PersonalOsApiClient);
  const client = new Client({ name: "test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  try {
    const tool = (await client.listTools()).tools.find(
      (candidate) => candidate.name === "get_finance_agent_steps",
    );
    expect(tool?.annotations?.readOnlyHint).toBe(true);
    const result = await client.callTool({ name: "get_finance_agent_steps", arguments: {} });
    expect(result.structuredContent).toEqual({ result: steps });
    expect(api.getFinanceAgentSteps).toHaveBeenCalledOnce();
  } finally {
    await client.close();
    await server.close();
  }
});
