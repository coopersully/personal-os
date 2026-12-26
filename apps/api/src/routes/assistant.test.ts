import { Hono } from "hono";
import type { createAgentAccessWorkItemService } from "../agents/access-work-items.js";
import type { createAssistantService } from "../agents/assistant-service.js";
import type { createExecutionPolicyService } from "../agents/execution-policy-service.js";
import { errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerAssistantRoutes } from "./assistant.js";

const id = "11111111-1111-4111-8111-111111111111";
const now = "2026-07-28T15:00:00.000Z";
const profile = {
  categories: [],
  createdAt: now,
  domain: "mail" as const,
  id,
  instructions: [],
  objective: "Keep a clean inbox.",
  preferences: {},
  sourceContexts: [],
  status: "draft" as const,
  summary: "A high-signal inbox.",
  updatedAt: now,
  version: 1,
};
const item = {
  createdAt: now,
  domain: "mail" as const,
  expiresAt: null,
  id,
  importance: "normal" as const,
  kind: "important" as const,
  occursAt: null,
  relatedEntityId: null,
  relatedEntityType: null,
  source: null,
  status: "open" as const,
  summary: "Important mail.",
  title: "Important",
  updatedAt: now,
  version: 1,
};

describe("assistant setup routes", () => {
  it("uses the same profile and attention workflow for a scoped domain", async () => {
    const app = new Hono<AppEnv>();
    const assistant = {
      createAttentionItem: vi.fn(async () => item),
      getContext: vi.fn(async () => ({
        access: { grantedScopes: ["mail:read", "mail:write"] },
        generatedAt: now,
        identity: { actorType: "agent" as const, displayName: "nohmi test", userId: id },
        links: {
          activity: "https://app.example.com/activity",
          agentAccess: "https://app.example.com/settings?section=workspace-access",
          approvals: "https://app.example.com/reviews",
          recovery: "https://app.example.com/settings?section=connections",
          today: "https://app.example.com/today",
        },
        readiness: { domains: [] },
        time: { timestamp: now, timezone: "America/New_York" },
      })),
      getProfile: vi.fn(async () => profile),
      getSetupPlan: vi.fn(async () => ({
        currentStepId: "learn_preferences" as const,
        domain: "mail" as const,
      })),
      getSetupStatus: vi.fn(async () => ({ domains: [] })),
      listAttentionItemPage: vi.fn(async () => ({ items: [item], nextOffset: null, total: 1 })),
      updateAttentionItem: vi.fn(async () => ({ ...item, status: "resolved" as const })),
      upsertProfile: vi.fn(async () => profile),
    };
    const workItems = {
      list: vi.fn(async () => ({
        filteredTotal: 0,
        items: [],
        nextCursor: null,
        snapshotAt: now,
        summary: {
          byDomain: { calendar: 0, finances: 0, mail: 0, tasks: 0 },
          byKind: { attention: 0, review: 0 },
          total: 0,
        },
        unavailableDomains: [],
      })),
    };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["mail:read", "mail:write"]),
        userId: id,
      });
      context.set("requestId", "request-1");
      await next();
    });
    app.onError((error, context) =>
      context.json({ error: error instanceof Error ? error.message : "unknown" }, 403),
    );
    registerAssistantRoutes({
      app,
      assistant: assistant as unknown as ReturnType<typeof createAssistantService>,
      connectionGuide: {
        domains: [
          {
            domain: "mail",
            readScope: "mail:read",
            support: "executable_rules",
            writeScope: "mail:write",
          },
        ],
        mcpUrl: "https://mcp.example.com/mcp",
        skill: {
          displayName: "nohmi Guided Setup",
          installPrompt: "Install the nohmi skill.",
          invocation: "$nohmi-setup",
          name: "nohmi-setup",
          revision: "release-0.1.0",
          setupPrompt: "Set up nohmi.",
          sourceUrl: "https://example.com/nohmi-setup",
          version: "0.1.0",
        },
      },
      executionPolicy: {
        get: vi.fn(async () => ({ reviewBypassEnabled: false, version: 1 })),
        update: vi.fn(),
      } as unknown as ReturnType<typeof createExecutionPolicyService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
      workItems: workItems as unknown as ReturnType<typeof createAgentAccessWorkItemService>,
    });
    const json = { headers: { "content-type": "application/json" } };

    expect((await app.request("/v1/assistant/connection-guide")).status).toBe(200);
    expect((await app.request("/v1/assistant/execution-policy")).status).toBe(200);
    expect(
      (
        await app.request("/v1/assistant/execution-policy", {
          body: JSON.stringify({ expectedVersion: 1, reviewBypassEnabled: true }),
          headers: json.headers,
          method: "PATCH",
        })
      ).status,
    ).toBe(403);
    expect((await app.request("/v1/assistant/context")).status).toBe(200);
    expect((await app.request("/v1/assistant/setup-status")).status).toBe(200);
    expect(
      (await app.request("/v1/assistant/work-items?cursor=opaque-next&kind=review&limit=10"))
        .status,
    ).toBe(200);
    expect(workItems.list).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: "agent", userId: id }),
      { cursor: "opaque-next", kind: "review", limit: 10 },
      expect.arrayContaining([expect.objectContaining({ domain: "mail" })]),
    );
    const oversizedPage = await app.request("/v1/assistant/work-items?limit=11");
    expect(oversizedPage.status).toBe(403);
    expect((await oversizedPage.json()).error).toContain("10");
    expect(
      (await app.request("/v1/assistant/setup-plan?domain=mail&stepId=learn_preferences")).status,
    ).toBe(200);
    expect(assistant.getSetupPlan).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: "agent", userId: id }),
      { domain: "mail", stepId: "learn_preferences" },
    );
    expect((await app.request("/v1/assistant/profiles/mail")).status).toBe(200);
    expect(
      (
        await app.request("/v1/assistant/profiles/mail", {
          ...json,
          body: JSON.stringify({
            categories: [],
            domain: "mail",
            instructions: [],
            objective: profile.objective,
            preferences: {},
            sourceContexts: [],
            status: "draft",
            summary: profile.summary,
          }),
          method: "PUT",
        })
      ).status,
    ).toBe(200);
    const attentionPage = await app.request("/v1/assistant/attention?domain=mail&offset=0");
    expect(attentionPage.status).toBe(200);
    await expect(attentionPage.json()).resolves.toMatchObject({ nextOffset: null, total: 1 });
    expect(
      (
        await app.request("/v1/assistant/attention", {
          ...json,
          body: JSON.stringify({
            domain: "mail",
            expiresAt: null,
            importance: "normal",
            kind: "important",
            occursAt: null,
            relatedEntityId: null,
            relatedEntityType: null,
            source: null,
            summary: item.summary,
            title: item.title,
          }),
          method: "POST",
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await app.request(`/v1/assistant/attention/mail/${id}`, {
          ...json,
          body: JSON.stringify({ expectedVersion: 1, status: "resolved" }),
          method: "PATCH",
        })
      ).status,
    ).toBe(200);
    expect((await app.request("/v1/assistant/profiles/finances")).status).toBe(403);
    expect(assistant.upsertProfile).toHaveBeenCalledWith(
      expect.objectContaining({ domain: "mail" }),
      expect.objectContaining({ requestId: "request-1" }),
    );
    expect(assistant.getSetupPlan).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: "agent" }),
      { domain: "mail", stepId: "learn_preferences" },
    );
  });
});

it("refuses a profile whose body domain differs from the request path", async () => {
  const app = new Hono<AppEnv>();
  const upsertProfile = vi.fn();
  app.use("*", async (context, next) => {
    context.set("principal", {
      actorId: id,
      actorType: "user",
      scopes: new Set(["calendar:read", "calendar:write"]),
      userId: id,
    });
    context.set("requestId", "profile-domain-mismatch");
    await next();
  });
  app.onError(errorResponse);
  registerAssistantRoutes({
    app,
    assistant: { upsertProfile } as unknown as ReturnType<typeof createAssistantService>,
    connectionGuide: {} as Parameters<typeof registerAssistantRoutes>[0]["connectionGuide"],
    executionPolicy: {} as ReturnType<typeof createExecutionPolicyService>,
    mutationContext: (context) => ({
      principal: context.get("principal"),
      requestId: context.get("requestId"),
    }),
    workItems: {} as ReturnType<typeof createAgentAccessWorkItemService>,
  });
  const { createdAt: _c, id: _i, updatedAt: _u, version: _v, ...input } = profile;
  const response = await app.request("/v1/assistant/profiles/calendar", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, domain: "reminders" }),
  });
  expect(response.status).toBe(400);
  await expect(response.json()).resolves.toMatchObject({
    error: {
      code: "invalid_request",
      message: "The profile domain must match the request path.",
    },
  });
  expect(upsertProfile).not.toHaveBeenCalled();
});
