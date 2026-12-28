import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import { accessScopeSchema } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const healthy = "11111111-1111-4111-8111-111111111111";
const broken = "22222222-2222-4222-8222-222222222222";

async function sync(accountIds: string[]) {
  const server = createPersonalOsMcpServer({
    api: {
      syncFinanceAccount: vi.fn(async (id: string) => {
        if (id !== broken) return 3;
        throw new ApiClientError({
          code: "provider_unavailable",
          details: undefined,
          message: "The bank did not answer.",
          requestId: "request-1",
          status: 503,
        });
      }),
    } as unknown as PersonalOsApiClient,
    scopes: new Set(accessScopeSchema.options),
    timeZone: "UTC",
  });
  const client = new Client({ name: "finances-sync-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const response = await client.callTool({
      name: "sync_finance_accounts",
      arguments: { accountIds },
    });
    return response.structuredContent;
  } finally {
    await client.close();
    await server.close();
  }
}

describe("sync_finance_accounts", () => {
  it("never reports a sync that failed as completed", async () => {
    expect(await sync([broken])).toMatchObject({
      data: { syncedAccountIds: [] },
      diagnostics: { issues: [{ affectedWork: [broken] }] },
      outcome: "failed",
      remainingWork: { categories: ["account_sync"], count: 1 },
    });
    expect(await sync([healthy, broken])).toMatchObject({
      data: { syncedAccountIds: [healthy] },
      outcome: "work_remaining",
      remainingWork: { categories: ["account_sync"], count: 1 },
    });
    expect(await sync([healthy])).toMatchObject({
      outcome: "completed",
      remainingWork: { categories: [], count: 0 },
    });
  });
});
