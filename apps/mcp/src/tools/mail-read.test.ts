import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const id = "11111111-1111-4111-8111-111111111111";

async function read(getMailBrief: () => Promise<unknown>) {
  const server = createPersonalOsMcpServer({
    api: {
      getMailBrief: vi.fn(getMailBrief),
      getMailThread: vi.fn(async () => ({ id, subject: "Dinner on Friday" })),
      listMailMessages: vi.fn(async () => []),
    } as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(["mail:read"]),
    timeZone: "UTC",
  });
  const client = new Client({ name: "mail-read-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const response = await client.callTool({ name: "read_mail", arguments: { id } });
    expect(response.isError).not.toBe(true);
    return (response.structuredContent as { result: Record<string, unknown> }).result;
  } finally {
    await client.close();
    await server.close();
  }
}

describe("read_mail", () => {
  it("says when the brief failed instead of leaving an empty one", async () => {
    expect(await read(() => Promise.reject(new Error("timeout")))).toMatchObject({
      brief: null,
      briefError: expect.stringContaining("could not be made"),
      subject: "Dinner on Friday",
    });
    const brief = { event: null, next: "reply" };
    const whole = await read(async () => brief);
    expect(whole).toMatchObject({ brief });
    expect(whole).not.toHaveProperty("briefError");
  });
});
