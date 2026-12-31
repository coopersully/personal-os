import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const threadId = "11111111-1111-4111-8111-111111111111";
const revision = {
  candidates: [
    { id: "yes", label: "Yes", segments: [{ kind: "text", value: "Yes, that works." }] },
  ],
  category: "reply",
  evidence: "They ask for an answer by Monday.",
  sourceMessageId: "22222222-2222-4222-8222-222222222222",
  sourceThreadRevision: "2026-12-25T10:00:00.000Z",
  summary: "The lease needs a yes or no.",
  threadId,
  title: "Answer about the lease",
};
const saved = {
  ...revision,
  consequential: true,
  deadlineAt: "2026-12-28T17:00:00.000Z",
  expectedReplyAt: "2026-12-30T17:00:00.000Z",
  obligationKey: "reply",
  state: "open",
  urgency: "urgent",
  version: 3,
};

async function put(
  args: Record<string, unknown>,
  state = saved.state,
  current: Record<string, unknown> = {},
) {
  const putManagedMailDecision = vi.fn(
    async (_id: string, input: Record<string, unknown>) => input,
  );
  const server = createPersonalOsMcpServer({
    api: {
      getManagedMailDecision: vi.fn(async () => ({ ...saved, ...current, state })),
      putManagedMailDecision,
    } as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(["mail:read", "mail:write"]),
    timeZone: "UTC",
  });
  const client = new Client({ name: "mail-managed-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const response = await client.callTool({ name: "put_managed_mail_decision", arguments: args });
    expect(response.isError, JSON.stringify(response.content)).not.toBe(true);
    return putManagedMailDecision.mock.calls[0]?.[1];
  } finally {
    await client.close();
    await server.close();
  }
}

describe("put_managed_mail_decision", () => {
  it("keeps an urgent decision urgent when only its wording is revised", async () => {
    expect(await put({ ...revision, expectedVersion: 3 })).toMatchObject({
      consequential: true,
      deadlineAt: saved.deadlineAt,
      expectedReplyAt: saved.expectedReplyAt,
      urgency: "urgent",
    });
  });

  it("clears what the revision sends as null and leaves the rest", async () => {
    expect(await put({ ...revision, deadlineAt: null, expectedVersion: 3 })).toMatchObject({
      deadlineAt: null,
      expectedReplyAt: saved.expectedReplyAt,
      urgency: "urgent",
    });
  });

  it("does not carry one request's deadline into a new or different one", async () => {
    const fresh = {
      consequential: false,
      deadlineAt: null,
      expectedReplyAt: null,
      urgency: "digest",
    };
    expect(await put({ ...revision, expectedVersion: 0 })).toMatchObject(fresh);
    expect(
      await put({ ...revision, expectedVersion: 3, obligationKey: "sign-lease" }),
    ).toMatchObject(fresh);
    // Answered or dismissed: a new message in the same conversation is a new request.
    expect(await put({ ...revision, expectedVersion: 3 }, "resolved")).toMatchObject(fresh);
    expect(await put({ ...revision, expectedVersion: 3 }, "dismissed")).toMatchObject(fresh);
  });

  it("keeps the saved offer until the revision replaces it with replies or clears it", async () => {
    const offer = { kind: "task", title: "Sign the lease", dueAt: null };
    const wording = { ...revision, candidates: [], expectedVersion: 3 };
    expect(await put(wording, "open", { offer })).toMatchObject({ offer });
    expect(await put({ ...wording, offer: null }, "open", { offer })).toMatchObject({
      offer: null,
    });
    expect(await put({ ...revision, expectedVersion: 3 }, "open", { offer })).toMatchObject({
      offer: null,
    });
    expect(await put(wording, "resolved", { offer })).toMatchObject({ offer: null });
  });

  it("keeps a snoozed decision's deadline", async () => {
    expect(await put({ ...revision, expectedVersion: 3 }, "snoozed")).toMatchObject({
      deadlineAt: saved.deadlineAt,
      urgency: "urgent",
    });
  });
});
