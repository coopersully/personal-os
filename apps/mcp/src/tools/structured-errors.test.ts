import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import { accessScopeSchema } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const id = "11111111-1111-4111-8111-111111111111";

/** Tools that used to answer a refusal with its message alone. */
const calls = [
  ["list_goals", "listGoals", {}],
  ["create_goal", "createGoal", { title: "Run a half marathon" }],
  ["update_goal", "updateGoal", { id, expectedUpdatedAt: "2026-12-20T00:00:00.000Z" }],
  ["list_motives", "listMotives", {}],
  ["create_motive", "createMotive", { title: "Health" }],
  ["list_x_bookmarks", "listXBookmarks", {}],
  ["sync_x_bookmarks", "syncXBookmarks", {}],
  ["list_activity", "listActivityPage", {}],
  [
    "propose_schedule_decision",
    "createScheduleProposal",
    {
      expectedSourceRevision: "1",
      id,
      reason: "A free hour before lunch.",
      scheduledAt: "2026-12-28T15:00:00.000Z",
      sourceId: id,
      workspace: "tasks",
    },
  ],
  ["list_specialist_requests", "listSpecialistRequests", { workspace: "mail" }],
  ["ask_workspace_specialist", "askSpecialist", { id, prompt: "Any bills?", workspace: "mail" }],
  ["claim_specialist_request", "claimSpecialistRequest", { id, workspace: "mail" }],
  [
    "answer_specialist_request",
    "answerSpecialistRequest",
    { answer: "None.", id, lease: id, workspace: "mail" },
  ],
] as const;

describe("tool failures", () => {
  it.each(calls)("%s says what was wrong with the request", async (name, method, args) => {
    const error = {
      code: "invalid_request",
      details: [{ message: "Provide at least one goal change.", path: [] }],
      message: "The request did not match the expected shape.",
      requestId: "request-1",
      status: 400,
    };
    const server = createPersonalOsMcpServer({
      api: {
        [method]: vi.fn(async () => Promise.reject(new ApiClientError(error))),
      } as unknown as PersonalOsApiClient,
      scopes: new Set(accessScopeSchema.options),
      timeZone: "UTC",
    });
    const client = new Client({ name: "structured-errors-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const response = await client.callTool({ name, arguments: args });
      expect(response.isError).toBe(true);
      expect(response.structuredContent).toMatchObject({ error });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
