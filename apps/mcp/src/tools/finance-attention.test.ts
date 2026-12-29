import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";
import { availableToolNames } from "../tool-catalog.js";

const id = "11111111-1111-4111-8111-111111111111";
const readTools = [
  "get_finance_attention",
  "get_finance_glance",
  "get_finance_needs_you",
  "get_finance_months",
  "get_finance_payday",
  "get_finance_person_facts",
  "get_finance_budget_start",
  "get_finance_budget_start_preview",
  "get_finance_opening_position",
  "get_finance_evidence_refresh",
  "get_finance_review_batch_undo",
];
describe("Finance attention MCP authority", () => {
  it("discovers read-only status without exposing approval or execution capabilities", () => {
    const names = availableToolNames(new Set<AccessScope>(["finances:read"]), true);
    for (const tool of readTools) expect(names).toContain(tool);
    for (const tool of [
      "preview_finance_budget_start",
      "prepare_finance_evidence_refresh",
      "preview_finance_review_batch_undo",
      "execute_finance_review_batch_undo",
      "set_finance_person_facts",
    ])
      expect(names).not.toContain(tool);
    expect(names).not.toContain("apply_finance_budget_start");
  });
  it("requires all refresh grants and independent execution authority", () => {
    const writes = new Set<AccessScope>(["finances:read", "finances:write"]);
    expect(availableToolNames(writes, false)).toContain("preview_finance_budget_start");
    expect(availableToolNames(writes, false)).not.toContain("prepare_finance_evidence_refresh");
    writes.add("finances:maintain");
    expect(availableToolNames(writes, false)).toContain("prepare_finance_evidence_refresh");
    expect(availableToolNames(writes, false)).not.toContain("execute_finance_review_batch_undo");
    writes.add("finances:execute");
    expect(availableToolNames(writes, false)).toContain("execute_finance_review_batch_undo");
  });
  it("passes exact refresh inputs without inventing source evidence or approval", async () => {
    const api = { prepareFinanceEvidenceRefresh: vi.fn(async () => ({ id, status: "accepted" })) };
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read", "finances:write", "finances:maintain"]),
      readOnly: false,
      timeZone: "UTC",
    });
    const client = new Client({ name: "attention-test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const input = {
        sourceRefs: [{ accountId: id, expectedAccountRevision: "1" }],
        period: "2026-11",
        idempotencyKey: "refresh",
      };
      const result = await client.callTool({
        name: "prepare_finance_evidence_refresh",
        arguments: input,
      });
      expect(result.isError).not.toBe(true);
      expect(api.prepareFinanceEvidenceRefresh).toHaveBeenCalledWith(input);
      await expect(
        client.callTool({
          name: "execute_finance_review_batch_undo",
          arguments: { id, fingerprint: `sha256:${"a".repeat(64)}` },
        }),
      ).rejects.toThrow("not found");
    } finally {
      await client.close();
      await server.close();
    }
  });
  it("reads the Finances glance with read-only authority", async () => {
    const glance = { state: "cant_tell", reason: "Chase needs you to sign in again" };
    const api = { getFinanceGlance: vi.fn(async () => glance) };
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read"]),
      readOnly: true,
      timeZone: "UTC",
    });
    const client = new Client({ name: "glance-test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const result = await client.callTool({ name: "get_finance_glance", arguments: {} });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result.content)).toContain("Chase needs you to sign in again");
      expect(api.getFinanceGlance).toHaveBeenCalledWith();
    } finally {
      await client.close();
      await server.close();
    }
  });
  it("reads payday and relays the person's answers with write authority only", async () => {
    const tools = [
      "answer_finance_payday",
      "mark_finance_payday_moved",
      "undo_finance_payday_answer",
    ];
    const names = (...scopes: AccessScope[]) => availableToolNames(new Set(scopes), false);
    for (const tool of tools) {
      expect(names("finances:read")).not.toContain(tool);
      expect(names("finances:read", "finances:write")).toContain(tool);
    }
    const api = {
      getFinancePayday: vi.fn(async () => ({ state: "ready" })),
      answerFinancePayday: vi.fn(async () => ({ state: "ready" })),
      markFinancePaydayMoved: vi.fn(async () => ({ state: "ready" })),
      undoFinancePaydayAnswer: vi.fn(async () => ({ state: "ready" })),
    };
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read", "finances:write"]),
      readOnly: false,
      timeZone: "UTC",
    });
    const client = new Client({ name: "payday-test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    const change = { id, expectedRevision: 1 };
    const answer = { id, expectedRevision: 0, answer: "hold", amountCents: 5_000 };
    try {
      for (const [name, args] of [
        ["get_finance_payday", {}],
        ["answer_finance_payday", answer],
        ["mark_finance_payday_moved", change],
        ["undo_finance_payday_answer", change],
      ] as const)
        expect((await client.callTool({ name, arguments: args })).isError).not.toBe(true);
      expect(api.getFinancePayday).toHaveBeenCalledWith();
      expect(api.answerFinancePayday).toHaveBeenCalledWith(answer);
      expect(api.markFinancePaydayMoved).toHaveBeenCalledWith(change);
      expect(api.undoFinancePaydayAnswer).toHaveBeenCalledWith(change);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it("reads the same monthly totals as the Months page, and takes no arguments", async () => {
    const months = { asOf: "2026-12-22", months: [], average: null, notes: [] };
    const api = { getFinanceMonths: vi.fn(async () => months) };
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read"]),
      readOnly: true,
      timeZone: "UTC",
    });
    const client = new Client({ name: "months-test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const result = await client.callTool({ name: "get_finance_months", arguments: {} });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result)).toContain("2026-12-22");
      expect(api.getFinanceMonths).toHaveBeenCalledWith();
      const refused = await client.callTool({
        name: "get_finance_months",
        arguments: { month: "2026-11" },
      });
      expect(refused.isError).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
  it("sets owner-only facts with write authority and returns every missing or inferred fact", async () => {
    expect(
      availableToolNames(new Set<AccessScope>(["finances:read", "finances:write"]), false),
    ).toContain("set_finance_person_facts");
    const facts = {
      facts: [
        {
          fact: "commitments",
          revision: 2,
          state: "inferred",
          amountCents: 120_000,
          source: "agent",
        },
        { fact: "protection_policy", state: "inferred", amountCents: 50_000, source: "inferred" },
      ],
      missing: [],
      inferred: ["commitments", "protection_policy"],
    };
    const api = {
      getFinancePersonFacts: vi.fn(async () => facts),
      setFinancePersonFacts: vi.fn(async () => facts),
    };
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read", "finances:write"]),
      readOnly: false,
      timeZone: "UTC",
    });
    const client = new Client({ name: "person-facts-test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const input = {
        facts: [
          {
            fact: "commitments",
            amountCents: 120_000,
            expectedRevision: 1,
            basis: "Supported estimate from the upcoming rent bill.",
          },
        ],
      };
      const result = await client.callTool({ name: "set_finance_person_facts", arguments: input });
      expect(result.isError).not.toBe(true);
      expect(api.setFinancePersonFacts).toHaveBeenCalledWith(input);
      expect(result.structuredContent).toMatchObject({
        result: { inferred: ["commitments", "protection_policy"] },
      });
      const read = await client.callTool({ name: "get_finance_person_facts", arguments: {} });
      expect(JSON.stringify(read.content)).toContain("protection_policy");
      expect(api.getFinancePersonFacts).toHaveBeenCalledWith();
      const duplicate = await client.callTool({
        name: "set_finance_person_facts",
        arguments: {
          facts: [
            { fact: "commitments", expectedRevision: 2, amountCents: 1, basis: "a" },
            { fact: "commitments", expectedRevision: 2, amountCents: 2, basis: "b" },
          ],
        },
      });
      expect(duplicate.isError).toBe(true);
      expect(api.setFinancePersonFacts).toHaveBeenCalledTimes(1);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("reads a month's close with every blocker and records exactly the shown selection", async () => {
    const selection = {
      accountIds: ["11111111-1111-4111-8111-111111111111"],
      entitlementRevision: 3,
      expectedRevision: 0,
    };
    const api = {
      getFinanceMonthClose: vi.fn(async () => ({
        month: "2026-12",
        state: "waiting",
        blockers: [
          { code: "posted_history_unproven", message: "Check these accounts." },
          { code: "set_aside_unlinked", message: "Link these set-asides." },
        ],
        selection,
      })),
      recordFinanceMonthClose: vi.fn(async () => ({ affected: [] })),
    };
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set<AccessScope>(["finances:read", "finances:write", "finances:execute"]),
      readOnly: false,
      timeZone: "UTC",
    });
    const client = new Client({ name: "month-close-test", version: "1" });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const read = await client.callTool({ name: "get_finance_month_close", arguments: {} });
      expect(api.getFinanceMonthClose).toHaveBeenCalledWith(undefined);
      expect(JSON.stringify(read.content)).toContain("posted_history_unproven");
      expect(JSON.stringify(read.content)).toContain("set_aside_unlinked");
      const input = {
        month: "2026-12",
        operation: "close",
        ...selection,
        idempotencyKey: "close-december",
      };
      const recorded = await client.callTool({
        name: "record_finance_month_close",
        arguments: input,
      });
      expect(recorded.isError).not.toBe(true);
      expect(api.recordFinanceMonthClose).toHaveBeenCalledWith({ ...input, startFresh: false });
      const mismatched = await client.callTool({
        name: "record_finance_month_close",
        arguments: { ...input, operation: "reopen" },
      });
      expect(mismatched.isError).toBe(true);
      expect(api.recordFinanceMonthClose).toHaveBeenCalledTimes(1);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
