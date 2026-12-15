import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";
import { availableToolNames } from "../tool-catalog.js";

const id = "11111111-1111-4111-8111-111111111111";

async function connect(api: Record<string, unknown>, scopes: AccessScope[], readOnly = false) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(scopes),
    readOnly,
    timeZone: "UTC",
  });
  const client = new Client({ name: "ui-parity-test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

describe("MCP shows the agent everything the app shows", () => {
  it("offers stated-decision recording only with write authority", () => {
    const read = availableToolNames(new Set<AccessScope>(["finances:read"]), true);
    expect(read).not.toContain("record_finance_stated_decisions");
    expect(read).not.toContain("undo_finance_stated_decision");
    const write = availableToolNames(
      new Set<AccessScope>(["finances:read", "finances:write"]),
      false,
    );
    expect(write).toContain("record_finance_stated_decisions");
    expect(write).toContain("undo_finance_stated_decision");
  });

  it("relays the person's stated decisions and their undo exactly", async () => {
    const api = {
      recordFinanceStatedDecisions: vi.fn(async () => ({
        recorded: [],
        remainingUnverifiedEffects: 0,
      })),
      undoFinanceStatedDecision: vi.fn(async () => ({ decisionId: id })),
    };
    const { client, close } = await connect(api, ["finances:read", "finances:write"]);
    try {
      const input = {
        decisions: [
          {
            effectId: id,
            transactionId: id,
            expectedTransactionUpdatedAt: "2026-12-15T12:00:00.000Z",
            categoryId: id,
            statement: "Joe's Pizza is Dining.",
            statedAt: "2026-12-15T11:59:00.000Z",
          },
        ],
      };
      const recorded = await client.callTool({
        name: "record_finance_stated_decisions",
        arguments: input,
      });
      expect(recorded.isError).not.toBe(true);
      expect(api.recordFinanceStatedDecisions).toHaveBeenCalledWith(input);
      const missingStatement = await client.callTool({
        name: "record_finance_stated_decisions",
        arguments: { decisions: [{ ...input.decisions[0], statement: " " }] },
      });
      expect(missingStatement.isError).toBe(true);
      expect(api.recordFinanceStatedDecisions).toHaveBeenCalledTimes(1);
      await client.callTool({
        name: "undo_finance_stated_decision",
        arguments: { decisionId: id },
      });
      expect(api.undoFinanceStatedDecision).toHaveBeenCalledWith(id);
    } finally {
      await close();
    }
  });

  it("pages capped Finance and attention lists and defaults approvals to pending", async () => {
    const page = { nextOffset: 50, total: 120 };
    const api = {
      getFinanceReviewQueuePage: vi.fn(async () => ({ ...page, reviews: [] })),
      listAttentionItemPage: vi.fn(async () => ({ ...page, items: [] })),
      listFinanceActionReviewPage: vi.fn(async () => ({ ...page, reviews: [] })),
      listFinanceQuestionPage: vi.fn(async () => ({ ...page, questions: [] })),
    };
    const { client, close } = await connect(
      api,
      ["finances:read", "mail:read", "calendar:read", "tasks:read"],
      true,
    );
    try {
      const queue = await client.callTool({
        name: "get_finance_review_queue",
        arguments: { offset: 50 },
      });
      expect(queue.structuredContent).toMatchObject({ result: { nextOffset: 50, total: 120 } });
      expect(api.getFinanceReviewQueuePage).toHaveBeenCalledWith({ limit: 50, offset: 50 });
      await client.callTool({ name: "list_finance_action_reviews", arguments: {} });
      expect(api.listFinanceActionReviewPage).toHaveBeenLastCalledWith({
        limit: 50,
        offset: 0,
        status: "pending",
      });
      await client.callTool({ name: "list_finance_action_reviews", arguments: { reviewId: id } });
      expect(api.listFinanceActionReviewPage).toHaveBeenLastCalledWith({
        limit: 50,
        offset: 0,
        reviewId: id,
        status: "all",
      });
      await client.callTool({ name: "list_finance_questions", arguments: { questionId: id } });
      expect(api.listFinanceQuestionPage).toHaveBeenLastCalledWith({
        limit: 50,
        offset: 0,
        questionId: id,
      });
      await client.callTool({ name: "list_finance_questions", arguments: {} });
      expect(api.listFinanceQuestionPage).toHaveBeenLastCalledWith({ limit: 50, offset: 0 });
      await client.callTool({
        name: "list_attention_items",
        arguments: { domain: "finances", offset: 100 },
      });
      expect(api.listAttentionItemPage).toHaveBeenCalledWith({
        domain: "finances",
        limit: 50,
        offset: 100,
        status: "open",
      });
    } finally {
      await close();
    }
  });

  it("pages back through texting history the app can scroll", async () => {
    const api = {
      getTextConversation: vi.fn(async () => ({ earlierCursor: null, hasEarlierMessages: false })),
    };
    const { client, close } = await connect(api, ["texting:read"], true);
    try {
      await client.callTool({
        name: "read_text_conversation",
        arguments: { beforeCursor: "earlier" },
      });
      expect(api.getTextConversation).toHaveBeenCalledWith("UTC", {
        beforeCursor: "earlier",
        limit: 100,
      });
    } finally {
      await close();
    }
  });
});
