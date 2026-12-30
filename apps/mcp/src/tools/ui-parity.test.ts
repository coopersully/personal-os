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
  it("offers stated-decision recording only with execute authority", () => {
    const read = availableToolNames(new Set<AccessScope>(["finances:read"]), true);
    expect(read).not.toContain("record_finance_stated_decisions");
    expect(read).not.toContain("undo_finance_stated_decision");
    const write = availableToolNames(
      new Set<AccessScope>(["finances:read", "finances:write"]),
      false,
    );
    expect(write).not.toContain("record_finance_stated_decisions");
    expect(write).not.toContain("undo_finance_stated_decision");
    const execute = availableToolNames(
      new Set<AccessScope>(["finances:read", "finances:write", "finances:execute"]),
      false,
    );
    expect(execute).toContain("record_finance_stated_decisions");
    expect(execute).toContain("undo_finance_stated_decision");
  });

  it("relays the person's stated decisions and their undo exactly", async () => {
    const api = {
      recordFinanceStatedDecisions: vi.fn(async () => ({
        recorded: [],
        remainingUnverifiedEffects: 0,
      })),
      undoFinanceStatedDecision: vi.fn(async () => ({ decisionId: id })),
    };
    const { client, close } = await connect(api, [
      "finances:read",
      "finances:write",
      "finances:execute",
    ]);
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
        arguments: { decisionId: id, expectedTransactionUpdatedAt: "2026-12-02T00:00:00.000Z" },
      });
      expect(api.undoFinanceStatedDecision).toHaveBeenCalledWith(id, {
        expectedTransactionUpdatedAt: "2026-12-02T00:00:00.000Z",
      });
    } finally {
      await close();
    }
  });

  it("pages the capped Finance review queue and attention items", async () => {
    const page = { nextOffset: 50, total: 120 };
    const api = {
      getFinanceReviewQueuePage: vi.fn(async () => ({ ...page, reviews: [] })),
      listAttentionItemPage: vi.fn(async () => ({ ...page, items: [] })),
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
      await client.callTool({
        name: "get_finance_review_queue",
        arguments: { transactionId: id, offset: 100 },
      });
      expect(api.getFinanceReviewQueuePage).toHaveBeenLastCalledWith({
        limit: 50,
        offset: 100,
        transactionId: id,
      });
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

  it("lists the items behind every Mail count and continues past each page", async () => {
    const questions = { items: [{ id }], nextCursor: "next-question", total: 101 };
    const obligations = { items: [{ id }], nextCursor: null, total: 1 };
    const api = {
      getMailReview: vi.fn(async () => ({ id, openQuestionCount: 101 })),
      listMailObligations: vi.fn(async () => obligations),
      listMailQuestions: vi.fn(async () => questions),
      listMailThreads: vi.fn(async () => []),
      listWaitingMailSenders: vi.fn(async () => ({ nextCursor: null, senders: [], total: 0 })),
      screenMailSenders: vi.fn(async (items: unknown) => ({ items })),
    };
    const { client, close } = await connect(api, ["mail:read", "mail:write"]);
    try {
      const review = await client.callTool({
        name: "get_mail_review",
        arguments: { reviewId: id },
      });
      expect(review.structuredContent).toMatchObject({
        result: { currentItems: { obligations, questions }, id, openQuestionCount: 101 },
      });
      expect(api.listMailQuestions).toHaveBeenCalledWith({ status: "open" });
      expect(api.listMailObligations).toHaveBeenCalledWith({
        states: ["open", "waiting", "deferred"],
      });
      await client.callTool({
        name: "list_mail_questions",
        arguments: { cursor: "next-question", status: "answered" },
      });
      expect(api.listMailQuestions).toHaveBeenLastCalledWith({
        cursor: "next-question",
        limit: 100,
        status: "answered",
      });
      await client.callTool({ name: "list_mail_obligations", arguments: { states: ["resolved"] } });
      expect(api.listMailObligations).toHaveBeenLastCalledWith({
        cursor: undefined,
        limit: 100,
        states: ["resolved"],
      });
      const before = { beforeId: id, beforeReceivedAt: "2026-12-15T12:00:00.000Z" };
      await client.callTool({ name: "list_mail", arguments: before });
      expect(api.listMailThreads).toHaveBeenCalledWith(expect.objectContaining(before));
      const half = await client.callTool({ name: "list_mail", arguments: { beforeId: id } });
      expect(half.isError).toBe(true);
      expect(api.listMailThreads).toHaveBeenCalledTimes(1);
      await client.callTool({ name: "list_waiting_mail_senders", arguments: {} });
      expect(api.listWaitingMailSenders).toHaveBeenLastCalledWith({
        cursor: undefined,
        limit: 100,
      });
      await client.callTool({
        name: "list_waiting_mail_senders",
        arguments: { cursor: "next-sender", limit: 20 },
      });
      expect(api.listWaitingMailSenders).toHaveBeenLastCalledWith({
        cursor: "next-sender",
        limit: 20,
      });
      const items = [
        { address: "pat@new.example", decision: "allowed" },
        { address: "robin@else.example", decision: null },
      ];
      await client.callTool({ name: "screen_mail_senders", arguments: { items } });
      expect(api.screenMailSenders).toHaveBeenCalledWith(items);
    } finally {
      await close();
    }
  });

  it("reports how many Finance questions and reviews are pending with each page", async () => {
    const api = {
      listFinanceActionReviews: vi.fn(async () => []),
      listFinanceActionReviewsPage: vi.fn(async () => ({ reviews: [], total: 3 })),
      listFinanceQuestions: vi.fn(async () => []),
      listFinanceQuestionsPage: vi.fn(async () => ({ questions: [], total: 2 })),
    };
    const { client, close } = await connect(api, ["finances:read"], true);
    try {
      const questions = await client.callTool({
        name: "list_finance_questions",
        arguments: { after: id },
      });
      expect(questions.structuredContent).toMatchObject({ result: { total: 2 } });
      expect(api.listFinanceQuestionsPage).toHaveBeenCalledWith({ after: id, limit: 50 });
      await client.callTool({ name: "list_finance_questions", arguments: { questionId: id } });
      expect(api.listFinanceQuestions).toHaveBeenCalledWith(50, id, undefined);
      const reviews = await client.callTool({ name: "list_finance_action_reviews", arguments: {} });
      expect(reviews.structuredContent).toMatchObject({ result: { total: 3 } });
      expect(api.listFinanceActionReviewsPage).toHaveBeenCalledWith({
        after: undefined,
        limit: 50,
      });
      await client.callTool({ name: "list_finance_action_reviews", arguments: { reviewId: id } });
      expect(api.listFinanceActionReviews).toHaveBeenCalledWith(50, id, undefined);
    } finally {
      await close();
    }
  });
});
