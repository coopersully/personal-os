import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const accountId = "11111111-1111-4111-8111-111111111111";
const draftId = "22222222-2222-4222-8222-222222222222";
const threadId = "33333333-3333-4333-8333-333333333333";

describe("update_mail_draft", () => {
  it("refuses an update that would silently drop the recipients or the conversation", async () => {
    const updateMailDraft = vi.fn(async (_id: string, input: object) => input);
    const server = createPersonalOsMcpServer({
      api: { updateMailDraft } as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["mail:read", "mail:write"]),
      timeZone: "UTC",
    });
    const client = new Client({ name: "mail-management-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const changed = {
      accountId,
      body: "A shorter reply.",
      draftId,
      expectedUpdatedAt: "2026-12-25T10:00:00.000Z",
      subject: "Re: Lunch",
    };
    const kept = { cc: [], threadId, to: [{ address: "person@example.com", name: "Person" }] };
    try {
      for (const field of ["to", "cc", "threadId"] as const) {
        const { [field]: _left, ...rest } = kept;
        const refused = await client.callTool({
          name: "update_mail_draft",
          arguments: { ...changed, ...rest },
        });
        expect(refused.isError, field).toBe(true);
        expect(JSON.stringify(refused.content)).toContain(field);
      }
      expect(updateMailDraft).not.toHaveBeenCalled();

      const saved = await client.callTool({
        name: "update_mail_draft",
        arguments: { ...changed, ...kept },
      });
      expect(saved.isError).not.toBe(true);
      const { draftId: _id, ...content } = changed;
      expect(updateMailDraft).toHaveBeenCalledExactlyOnceWith(draftId, { ...content, ...kept });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
