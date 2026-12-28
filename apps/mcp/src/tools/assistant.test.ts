import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

async function connect(api: Record<string, unknown>, scopes: AccessScope[]) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(scopes),
    timeZone: "UTC",
  });
  const client = new Client({ name: "assistant-test", version: "1" });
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

const saved = {
  categories: [{ description: "Bills and receipts", examples: [], key: "bills", label: "Bills" }],
  domain: "mail",
  instructions: ["Never archive mail from family."],
  objective: "Keep a clean inbox.",
  preferences: { inboxStyle: "signal_only" },
  sourceContexts: [{ notes: null, purpose: "Primary", sourceId: "mail-1", sourceLabel: "Main" }],
  status: "active",
  summary: "A low-noise inbox.",
  version: 4,
};

describe("save_domain_profile", () => {
  it("keeps the saved parts of a profile an update leaves out", async () => {
    const upsertDomainProfile = vi.fn(async (input: object) => input);
    const { client, close } = await connect(
      { getDomainProfile: vi.fn(async () => saved), upsertDomainProfile },
      ["mail:read", "mail:write"],
    );
    try {
      const response = await client.callTool({
        name: "save_domain_profile",
        arguments: {
          domain: "mail",
          expectedVersion: 4,
          instructions: [],
          objective: "Keep a clean inbox.",
          summary: "Only mail that needs an answer.",
        },
      });
      expect(response.isError).not.toBe(true);
      expect(upsertDomainProfile).toHaveBeenCalledWith({
        categories: saved.categories,
        domain: "mail",
        expectedVersion: 4,
        instructions: [],
        objective: "Keep a clean inbox.",
        preferences: saved.preferences,
        sourceContexts: saved.sourceContexts,
        status: "draft",
        summary: "Only mail that needs an answer.",
      });
    } finally {
      await close();
    }
  });

  it("starts a new profile with empty parts and reads nothing first", async () => {
    const getDomainProfile = vi.fn();
    const upsertDomainProfile = vi.fn(async (input: object) => input);
    const { client, close } = await connect({ getDomainProfile, upsertDomainProfile }, [
      "mail:read",
      "mail:write",
    ]);
    try {
      await client.callTool({
        name: "save_domain_profile",
        arguments: { domain: "mail", objective: "Keep a clean inbox.", summary: "Low noise." },
      });
      expect(getDomainProfile).not.toHaveBeenCalled();
      expect(upsertDomainProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          categories: [],
          instructions: [],
          preferences: {},
          sourceContexts: [],
          status: "draft",
        }),
      );
    } finally {
      await close();
    }
  });
});
