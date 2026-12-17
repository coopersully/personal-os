import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { createApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsToolSurface } from "../tool-surface.js";
import { registerFinanceRepairTools } from "./finances-repair.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const repairId = "22222222-2222-4222-8222-222222222222";
const revision = "b".repeat(64);

async function connect(scopes: AccessScope[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const api = createApiClient({ baseUrl: "https://api.example.test", token: "token", fetch });
  const server = new McpServer({ name: "repair-test", version: "1" });
  const surface = createPersonalOsToolSurface(server, {
    appBaseUrl: "https://example.test",
    includeCompatibility: false,
    readOnly: false,
    scopes: new Set(scopes),
  });
  registerFinanceRepairTools(surface, api);
  const client = new Client({ name: "client", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    fetch,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

it("forwards repair and diagnostic tools to their API routes", async () => {
  const session = await connect([
    "finances:read",
    "finances:write",
    "finances:execute",
    "audit:read",
  ]);
  const repair = { id: repairId, accountId, status: "queued" };
  const cases: Array<[string, Record<string, unknown>, string, string, unknown]> = [
    [
      "request_finance_account_repair",
      { accountId, months: 6 },
      "POST",
      `/v1/finances/accounts/${accountId}/repair`,
      { repair },
    ],
    [
      "get_finance_account_repair",
      { accountId },
      "GET",
      `/v1/finances/accounts/${accountId}/repair`,
      { repair: null },
    ],
    [
      "get_finance_account_repair",
      { accountId, repairId },
      "GET",
      `/v1/finances/repairs/${repairId}`,
      { repair },
    ],
    [
      "apply_finance_account_repair",
      { repairId, revision, idempotencyKey: "apply" },
      "POST",
      `/v1/finances/repairs/${repairId}/apply`,
      { repair: { ...repair, status: "applied" } },
    ],
    [
      "explain_finance_upkeep_blocker",
      {},
      "GET",
      "/v1/finances/diagnostics/upkeep",
      { diagnosis: { state: "clear" } },
    ],
    [
      "find_finance_leftover_accounts",
      {},
      "GET",
      "/v1/finances/diagnostics/leftover-accounts",
      { diagnosis: { accounts: [] } },
    ],
    [
      "find_finance_missing_source_facts",
      {},
      "GET",
      "/v1/finances/diagnostics/missing-source-facts",
      { diagnosis: { total: 0 } },
    ],
    [
      "find_finance_stale_balances",
      { thresholdDays: 5 },
      "GET",
      "/v1/finances/diagnostics/stale-balances?thresholdDays=5",
      { diagnosis: { accounts: [] } },
    ],
    [
      "get_finance_connection_health",
      {},
      "GET",
      "/v1/finances/diagnostics/connections",
      { diagnosis: { connections: [] } },
    ],
    [
      "get_activity_volume",
      { days: 3 },
      "GET",
      "/v1/audit/volume?days=3",
      { volume: { total: 0 } },
    ],
  ];
  for (const [name, args, method, path, body] of cases) {
    session.fetch.mockResolvedValueOnce(json(body));
    const response = await session.client.callTool({ name, arguments: args });
    expect(response.isError, name).not.toBe(true);
    const [url, init] = session.fetch.mock.calls.at(-1) ?? [];
    expect(String(url), name).toBe(`https://api.example.test${path}`);
    expect(init?.method ?? "GET", name).toBe(method);
    expect(response.structuredContent, name).toMatchObject({
      result: Object.values(body as object)[0],
    });
  }
  const applyInit = session.fetch.mock.calls[3]?.[1];
  expect(JSON.parse(String(applyInit?.body))).toEqual({ revision, idempotencyKey: "apply" });
  await session.close();
});

it("returns the API's structured error and hides tools without scope", async () => {
  const session = await connect(["finances:read"]);
  const { tools } = await session.client.listTools();
  const names = tools.map((tool) => tool.name);
  expect(names).toContain("explain_finance_upkeep_blocker");
  expect(names).not.toContain("apply_finance_account_repair");
  expect(names).not.toContain("get_activity_volume");
  session.fetch.mockResolvedValueOnce(
    json({ error: { code: "not_found", message: "The account repair was not found." } }, 404),
  );
  const response = await session.client.callTool({
    name: "get_finance_account_repair",
    arguments: { accountId, repairId },
  });
  expect(response.structuredContent).toMatchObject({ error: { code: "not_found", status: 404 } });
  await session.close();
});
