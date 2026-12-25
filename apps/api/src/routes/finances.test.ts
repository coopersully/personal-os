import type { Database } from "@personal-os/database";
import { type AccessScope, financeLedgerChallengeChecks } from "@personal-os/domain";
import { Hono } from "hono";
import { ZodError } from "zod";
import { AppError, errorResponse } from "../errors.js";
import type { createFinanceBudgetPolicyService } from "../finance/budget-policy-service.js";
import type { createFinancePositionService } from "../finance/position-service.js";
import type { createFinanceActionService } from "../finance-action-service.js";
import type { FinanceMaintenanceService } from "../finance-maintenance-service.js";
import type { FinancePeriodReviewService } from "../finance-period-review-service.js";
import type { createFinanceService } from "../finance-service.js";
import type { FinanceStatusService } from "../finance-status-service.js";
import type { AppEnv } from "../types.js";
import { registerFinanceRoutes } from "./finances.js";

const id = "11111111-1111-4111-8111-111111111111";

describe("finance routes", () => {
  it("admits source facts only through the action pipeline with read/write authority and the private presenting session", async () => {
    const app = new Hono<AppEnv>();
    let scopes = new Set<AccessScope>(["finances:read", "finances:write"]);
    let actorType: "user" | "agent" = "user";
    const performDirect = vi.fn(async () => ({ status: "applied", result: { entries: [] } }));
    app.use("*", async (c, next) => {
      c.set("principal", { actorId: id, actorType, scopes, userId: id });
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRoutes({
      app,
      actions: { performDirect } as unknown as ReturnType<typeof createFinanceActionService>,
      finances: {} as ReturnType<typeof createFinanceService>,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: {} as FinanceStatusService,
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: "admit-source" }),
    });
    const body = {
      idempotencyKey: "source-admission",
      targets: [
        { transactionId: id, expectedTransactionRevision: "1", expectedAccountRevision: "2" },
      ],
    };
    const send = (session = true, input: unknown = body) =>
      app.request("/v1/finances/provider-transaction-evidence/admit", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(session ? { authorization: "Session synthetic-session" } : {}),
        },
        body: JSON.stringify(input),
      });
    const response = await send();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(performDirect).toHaveBeenLastCalledWith(
      "transaction",
      { ...body, operation: "admit_source_facts" },
      expect.objectContaining({ sourceFactsSessionHash: expect.stringMatching(/^[a-f0-9]{64}$/) }),
    );
    expect((await send(false)).status).toBe(403);
    expect((await send(true, { ...body, currencyCode: "USD" })).status).toBe(400);
    scopes = new Set(["finances:read"]);
    expect((await send()).status).toBe(403);
    scopes = new Set(["finances:write"]);
    expect((await send()).status).toBe(403);
    scopes = new Set(["finances:read", "finances:write", "finances:execute"]);
    actorType = "agent";
    expect((await send(false)).status).toBe(200);
    expect(performDirect).toHaveBeenCalledTimes(2);
    expect(performDirect).toHaveBeenLastCalledWith(
      "transaction",
      { ...body, operation: "admit_source_facts" },
      expect.not.objectContaining({ sourceFactsSessionHash: expect.anything() }),
    );
  });

  it("reads historical evidence with read-only scope, exact presenting session and no-store", async () => {
    const app = new Hono<AppEnv>();
    let scopes = new Set<AccessScope>(["finances:read"]);
    let actorType: "user" | "agent" = "user";
    const readFinanceProviderTransactionEvidence = vi.fn(async () => ({
      coverage: "unavailable",
      reason: "not_initialized",
    }));
    app.use("*", async (c, next) => {
      c.set("principal", { actorId: id, actorType, scopes, userId: id });
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: {} as FinanceStatusService,
      finances: { readFinanceProviderTransactionEvidence } as unknown as ReturnType<
        typeof createFinanceService
      >,
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: "history-read" }),
    });
    const request = (body: unknown, session = true) =>
      app.request("/v1/finances/provider-transaction-evidence", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(session ? { authorization: "Session synthetic-history-session" } : {}),
        },
        body: JSON.stringify(body),
      });
    const response = await request({ transactionIds: [id] });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(readFinanceProviderTransactionEvidence).toHaveBeenCalledWith(
      expect.objectContaining({ userId: id }),
      { transactionIds: [id] },
      expect.stringMatching(/^[0-9a-f]{64}$/),
    );
    expect((await request({ transactionIds: [id], userId: id })).status).toBe(400);
    expect((await request({ transactionIds: [id] }, false)).status).toBe(403);
    actorType = "agent";
    expect((await request({ transactionIds: [id] }, false)).status).toBe(200);
    expect(readFinanceProviderTransactionEvidence).toHaveBeenLastCalledWith(
      expect.objectContaining({ actorType: "agent" }),
      { transactionIds: [id] },
      undefined,
    );
    scopes = new Set();
    expect((await request({ transactionIds: [id] })).status).toBe(403);
    expect(readFinanceProviderTransactionEvidence).toHaveBeenCalledTimes(2);
  });

  it("reads configuration only for the authenticated owner without write scope", async () => {
    const app = new Hono<AppEnv>();
    let scopes = new Set<AccessScope>(["finances:read"]);
    const getFinanceConfiguration = vi
      .fn()
      .mockResolvedValue({ profile: { state: "loaded", value: null } });
    app.use("*", async (context, next) => {
      context.set("principal", { actorId: id, actorType: "user", scopes, userId: id });
      context.set("requestId", "configuration-read");
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: {} as FinanceStatusService,
      finances: { getFinanceConfiguration } as unknown as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });
    const response = await app.request("/v1/finances/configuration?userId=foreign");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getFinanceConfiguration).toHaveBeenCalledWith(id, "configuration-read");
    scopes = new Set();
    expect((await app.request("/v1/finances/configuration")).status).toBe(403);
    expect(getFinanceConfiguration).toHaveBeenCalledTimes(1);
  });

  it("reads canonical position evidence for the authenticated tenant and validates scope", async () => {
    const app = new Hono<AppEnv>();
    let scopes = new Set<AccessScope>(["finances:read"]);
    const position = { revision: "position-1" };
    const readPosition = vi.fn(async () => position);
    const getSafeToSpendBasis = vi
      .fn()
      .mockResolvedValueOnce({
        left: { verdict: { state: "estimate", amountCents: 42_000, untilDate: "2026-09-30" } },
      })
      .mockResolvedValueOnce({ left: { verdict: { state: "unknown", reason: "no_payday" } } });
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes,
        userId: id,
      });
      context.set("requestId", "position-route");
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financePosition: { readPosition } as unknown as ReturnType<
        typeof createFinancePositionService
      >,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: { getSafeToSpendBasis } as unknown as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const response = await app.request(
      `/v1/finances/position?from=2026-09-01&through=2026-09-30&accountIds=${id}`,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      position,
      leftToSpend: { amountCents: 42_000, untilDate: "2026-09-30", unavailableReason: null },
    });
    expect(getSafeToSpendBasis).toHaveBeenCalledWith(id);
    expect(readPosition).toHaveBeenCalledWith(id, {
      accountIds: [id],
      from: "2026-09-01",
      through: "2026-09-30",
    });

    const unknown = await app.request("/v1/finances/position?from=2026-09-01&through=2026-09-30");
    await expect(unknown.json()).resolves.toMatchObject({
      leftToSpend: { amountCents: null, untilDate: null, unavailableReason: "no_payday" },
    });
    readPosition.mockClear();

    const foreignTenant = await app.request(
      `/v1/finances/position?from=2026-09-01&through=2026-09-30&userId=22222222-2222-4222-8222-222222222222`,
    );
    const reversed = await app.request("/v1/finances/position?from=2026-10-01&through=2026-09-30");
    expect(foreignTenant.status).toBe(400);
    expect(reversed.status).toBe(400);
    expect(readPosition).not.toHaveBeenCalled();

    scopes = new Set<AccessScope>(["finances:write"]);
    const missingReadScope = await app.request(
      "/v1/finances/position?from=2026-09-01&through=2026-09-30",
    );
    expect(missingReadScope.status).toBe(403);
    expect(readPosition).not.toHaveBeenCalled();
  });

  it("registers scoped budget policy reads and normalizes list pagination", async () => {
    const app = new Hono<AppEnv>();
    let actorType: "agent" | "user" = "user";
    const policy = {
      executionAvailable: false,
      executionUnavailableReasons: ["authority_not_wired", "position_commit_fence_not_wired"],
      id,
    };
    const listPolicies = vi.fn(async () => [policy]);
    const getPolicy = vi.fn(async () => policy);
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType,
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "budget-policy-route");
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRoutes({
      app,
      financeBudgetPolicies: { getPolicy, listPolicies } as unknown as ReturnType<
        typeof createFinanceBudgetPolicyService
      >,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const listed = await app.request(`/v1/finances/budget-policies?limit=25&beforeId=${id}`);
    const fetched = await app.request(`/v1/finances/budget-policies/${id}`);

    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toEqual({ policies: [policy] });
    await expect(fetched.json()).resolves.toEqual({ policy });
    expect(listPolicies).toHaveBeenCalledWith(id, { beforeId: id, limit: 25 });
    expect(getPolicy).toHaveBeenCalledWith(id, id);

    actorType = "agent";
    const agentRead = await app.request("/v1/finances/budget-policies?limit=25");
    expect(agentRead.status).toBe(200);
    await expect(agentRead.json()).resolves.toEqual({ policies: [policy] });
    expect(listPolicies).toHaveBeenCalledTimes(2);
  });

  it("forwards human budget policy lifecycle mutations with execution unavailable", async () => {
    const app = new Hono<AppEnv>();
    const policy = {
      executionAvailable: false,
      executionUnavailableReasons: ["authority_not_wired", "position_commit_fence_not_wired"],
      id,
    };
    const disablePolicy = vi.fn(async () => policy);
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "user",
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "budget-policy-disable");
      await next();
    });
    registerFinanceRoutes({
      app,
      db: {
        query: { executionPolicySettings: { findFirst: vi.fn(async () => undefined) } },
      } as unknown as Database,
      financeBudgetPolicies: { disablePolicy } as unknown as ReturnType<
        typeof createFinanceBudgetPolicyService
      >,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const response = await app.request(`/v1/finances/budget-policies/${id}/disable`, {
      body: JSON.stringify({ expectedLifecycleRevision: 1, idempotencyKey: "disable-policy" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ policy });
    expect(disablePolicy).toHaveBeenCalledWith(
      {
        actorId: id,
        actorType: "user",
        bypassEnabled: false,
        canMutate: true,
        canSelfApprove: false,
        requestId: "budget-policy-disable",
        userId: id,
      },
      id,
      { expectedLifecycleRevision: 1, idempotencyKey: "disable-policy" },
    );
  });

  it("does not serialize an absent playbook dependency and disables caching", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "user",
        scopes: new Set(["finances:read"]),
        userId: id,
      });
      await next();
    });
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: "playbook-route",
      }),
    });

    const response = await app.request("/v1/finances/playbook");

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ error: "Finance playbook unavailable." });
  });

  it("returns a private playbook response when its service is registered", async () => {
    const app = new Hono<AppEnv>();
    const get = vi.fn(async () => ({ playbook: { version: "1.0.0" } }));
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "user",
        scopes: new Set(["finances:read"]),
        userId: id,
      });
      await next();
    });
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financePlaybook: { get } as never,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: "playbook-route",
      }),
    });

    const response = await app.request("/v1/finances/playbook");

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ playbook: { version: "1.0.0" } });
    expect(get).toHaveBeenCalledWith(id);
  });

  it.each(["user", "agent"] as const)(
    "parses account discovery and selects artwork for %s",
    async (actorType) => {
      const app = new Hono<AppEnv>();
      const listFinanceAccounts = vi.fn(async () => ({
        accounts: [],
        accountSemantics: {
          excludedAccountIds: [],
          possibleDuplicateGroups: [],
          trustworthy: true,
          unresolvedOwnershipAccountIds: [],
        },
        totals: { cash: 0, debt: 0, investments: 0, netWorth: 0, otherAssets: 0 },
      }));
      app.use("*", async (context, next) => {
        context.set("principal", {
          actorId: id,
          actorType,
          scopes: new Set(["finances:read"]),
          userId: id,
        });
        context.set("requestId", "request-accounts");
        await next();
      });
      registerFinanceRoutes({
        app,
        financeMaintenance: {} as FinanceMaintenanceService,
        financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
        finances: { listFinanceAccounts } as unknown as ReturnType<typeof createFinanceService>,
        mutationContext: (context) => ({
          principal: context.get("principal"),
          requestId: context.get("requestId"),
        }),
      });

      const response = await app.request(
        "/v1/finances/accounts?kind=investment&query=%20IRA%20&includeExcluded=false",
      );
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({ totals: { netWorth: 0 } });
      expect(listFinanceAccounts).toHaveBeenCalledWith(
        id,
        {
          includeExcluded: false,
          kind: "investment",
          query: "IRA",
        },
        actorType === "user",
      );
    },
  );

  it.each(["user", "agent"] as const)(
    "returns Finance status with appropriate artwork for %s",
    async (actorType) => {
      const app = new Hono<AppEnv>();
      const getFinanceStatus = vi.fn(async () => ({ domain: "finances" }));
      app.use("*", async (context, next) => {
        context.set("principal", {
          actorId: id,
          actorType,
          scopes: new Set(["finances:read"]),
          userId: id,
        });
        context.set("requestId", "request-status");
        await next();
      });
      app.onError((error, context) =>
        context.json({ error: error instanceof Error ? error.message : "unknown" }, 403),
      );
      registerFinanceRoutes({
        app,
        financeMaintenance: {} as FinanceMaintenanceService,
        financeStatus: { getFinanceStatus } as unknown as FinanceStatusService,
        finances: {} as ReturnType<typeof createFinanceService>,
        mutationContext: (context) => ({
          principal: context.get("principal"),
          requestId: context.get("requestId"),
        }),
      });

      const response = await app.request("/v1/finances/status?start=2026-08-01&end=2026-08-15");

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ status: { domain: "finances" } });
      expect(getFinanceStatus).toHaveBeenCalledWith(
        id,
        {
          type: "window",
          start: "2026-08-01",
          end: "2026-08-15",
        },
        undefined,
        actorType === "user",
      );
    },
  );

  it("compares scenarios on the read scope and forwards a complete budget plan", async () => {
    const app = new Hono<AppEnv>();
    const setBudgetPlan = vi.fn(async (input) => input);
    const performDirect = vi.fn(async () => ({ status: "pending_review", review: { id } }));
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "user",
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "finance-plan");
      await next();
    });
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: { setBudgetPlan } as unknown as ReturnType<typeof createFinanceService>,
      actions: { performDirect } as unknown as ReturnType<typeof createFinanceActionService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });
    const scenario = await app.request("/v1/finances/scenarios/compare", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        alternatives: [],
        asOf: "2026-08-01",
        baseline: { label: "Base", monthlyIncome: 1, startingCash: 0 },
        horizonMonths: 1,
      }),
    });
    expect(scenario.status).toBe(200);
    await expect(scenario.json()).resolves.toMatchObject({
      scenario: { baseline: { label: "Base" } },
    });
    const input = {
      allocations: [{ categoryId: id, limit: 1 }],
      month: "2026-08",
      rationale: "Plan.",
    };
    const plan = await app.request("/v1/finances/budget-plan", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    expect(plan.status).toBe(202);
    await expect(plan.json()).resolves.toMatchObject({ status: "pending_review", review: { id } });
    expect(setBudgetPlan).not.toHaveBeenCalled();
    const categoryInput = { category: "Food", limit: 100, month: "2026-08" };
    const category = await app.request("/v1/finances/budgets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(categoryInput),
    });
    expect(category.status).toBe(202);
    await expect(category.json()).resolves.toMatchObject({ status: "pending_review" });
    expect(performDirect).toHaveBeenCalledWith(
      "budget_plan",
      expect.objectContaining(categoryInput),
      expect.objectContaining({ requestId: "finance-plan" }),
    );
    expect(performDirect).toHaveBeenCalledWith(
      "budget_plan",
      expect.objectContaining(input),
      expect.objectContaining({ requestId: "finance-plan" }),
    );
  });

  it("keeps setup and owned attention agent-accessible while sensitive actions without execution authority stay denied", async () => {
    const app = new Hono<AppEnv>();
    const finances = {
      createAccount: vi.fn(),
      createBudget: vi.fn(),
      createTransaction: vi.fn(),
      deleteAccount: vi.fn(),
      getAutomationSettings: vi.fn(async () => ({ reviewBypassEnabled: false })),
      getGuidedSetupContext: vi.fn(async () => ({ ready: true })),
      mergeMerchants: vi.fn(),
      proposeCategorizations: vi.fn(async () => ({ items: [], nextCursor: null })),
      resolveAlert: vi.fn(),
      resolveReview: vi.fn(),
      syncPlaidAccount: vi.fn(),
      updateMerchant: vi.fn(),
      updateRecurringObligation: vi.fn(),
      upsertAttentionItem: vi.fn(async () => ({ id })),
    };
    const performDirect = vi.fn(async () => ({
      review: {
        actionKind: "budget_plan",
        assumptions: [],
        changes: [{ entityId: null, entityType: "finance_budget_plan", summary: "Apply budget." }],
        expectedRevision: null,
        fingerprint: "pending-budget",
        id,
        rationale: "Requested budget.",
        requestedAt: "2026-08-17T00:00:00.000Z",
        requestingAgentId: id,
        runId: null,
        sourceRefs: [],
        status: "pending" as const,
      },
      status: "pending_review" as const,
    }));
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "request-1");
      await next();
    });
    app.onError((error, context) =>
      context.json({ error: error instanceof Error ? error.message : "unknown" }, 403),
    );
    registerFinanceRoutes({
      actions: { performDirect } as never,
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: finances as unknown as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });
    const json = {
      body: "{}",
      headers: { "content-type": "application/json" },
      method: "POST",
    };

    expect((await app.request("/v1/finances/guided-setup")).status).toBe(200);
    expect((await app.request("/v1/finances/categorizations/propose")).status).toBe(200);
    expect(
      (
        await app.request(`/v1/finances/transactions/${id}/attention`, {
          body: JSON.stringify({
            summary: "Review this transaction.",
            title: "Finance review",
          }),
          headers: { "content-type": "application/json" },
          method: "PUT",
        })
      ).status,
    ).toBe(200);
    const humanOnlyResponses = await Promise.all([
      app.request("/v1/finances/accounts", json),
      app.request(`/v1/finances/accounts/${id}`, { method: "DELETE" }),
      app.request(`/v1/finances/accounts/${id}/sync`, json),
      app.request(`/v1/finances/review/${id}`, json),
    ]);
    for (const response of humanOnlyResponses) {
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        error: expect.stringMatching(
          /interactive user session|waiting for review|execution authority/,
        ),
      });
    }
    const queued = await app.request("/v1/finances/budgets", {
      body: JSON.stringify({ category: "Housing", limit: 2_000, month: "2026-08" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(queued.status).toBe(202);
    await expect(queued.json()).resolves.toMatchObject({ status: "pending_review" });
    expect(performDirect).toHaveBeenCalledWith(
      "budget_plan",
      expect.objectContaining({ category: "Housing" }),
      expect.objectContaining({ requestId: "request-1" }),
    );
    expect(finances.getGuidedSetupContext).toHaveBeenCalledWith(id, false);
    expect(finances.proposeCategorizations).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ limit: 50, review: "all" }),
    );
    expect(finances.upsertAttentionItem).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ importance: "high", kind: "important" }),
      expect.objectContaining({ requestId: "request-1" }),
    );
    expect(finances.createAccount).not.toHaveBeenCalled();
    expect(finances.deleteAccount).not.toHaveBeenCalled();
    expect(finances.createBudget).not.toHaveBeenCalled();
    expect(finances.syncPlaidAccount).not.toHaveBeenCalled();
    expect(finances.updateRecurringObligation).not.toHaveBeenCalled();
    expect(finances.resolveAlert).not.toHaveBeenCalled();
    expect(finances.updateMerchant).not.toHaveBeenCalled();
    expect(finances.mergeMerchants).not.toHaveBeenCalled();
    expect(finances.resolveReview).not.toHaveBeenCalled();
    expect(finances.createTransaction).not.toHaveBeenCalled();
  });

  it("returns the action service disposition and never accepts a bypass token or tool input", async () => {
    const app = new Hono<AppEnv>();
    const budget = { category: "Housing", id, limit: 2_000, month: "2026-08" };
    const finances = {
      createBudget: vi.fn(async () => budget),
      getAutomationSettings: vi.fn(async () => ({ reviewBypassEnabled: true })),
    };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "request-agent-budget");
      await next();
    });
    app.onError((error, context) =>
      context.json({ error: error instanceof Error ? error.message : "unknown" }, 403),
    );
    registerFinanceRoutes({
      actions: {
        performDirect: vi.fn(async () => ({ result: budget, status: "applied" as const })),
      } as never,
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: finances as unknown as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const created = await app.request("/v1/finances/budgets", {
      body: JSON.stringify({ category: "Housing", limit: 2_000, month: "2026-08" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(created.status).toBe(200);
    await expect(created.json()).resolves.toEqual({ result: budget, status: "applied" });
    expect(finances.getAutomationSettings).not.toHaveBeenCalled();
    expect(finances.createBudget).not.toHaveBeenCalled();

    const selfEnable = await app.request("/v1/finances/automation-settings", {
      body: JSON.stringify({ reviewBypassEnabled: true }),
      headers: { "content-type": "application/json" },
      method: "PATCH",
    });
    expect(selfEnable.status).toBe(404);
  });

  it("keeps POST proposal compatibility on the Finance read scope", async () => {
    const app = new Hono<AppEnv>();
    const finances = {
      listTransactions: vi.fn(async () => ({ items: [], nextCursor: null })),
      proposeCategorizations: vi.fn(async () => ({ items: [], nextCursor: "opaque-next" })),
    };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read"]),
        userId: id,
      });
      context.set("requestId", "request-read-only");
      await next();
    });
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: finances as unknown as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const response = await app.request("/v1/finances/categorizations/propose?cursor=opaque", {
      method: "POST",
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      nextCursor: "opaque-next",
      proposals: [],
    });
    expect(finances.proposeCategorizations).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ cursor: "opaque" }),
    );
    expect((await app.request("/v1/finances/transactions?pending=false")).status).toBe(200);
    expect(finances.listTransactions).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ pending: false }),
    );
    expect((await app.request("/v1/finances/transactions")).status).toBe(200);
    expect(finances.listTransactions).toHaveBeenLastCalledWith(
      id,
      expect.objectContaining({ limit: 50 }),
    );
    expect((await app.request("/v1/finances/categorizations/propose")).status).toBe(200);
    expect(finances.proposeCategorizations).toHaveBeenLastCalledWith(
      id,
      expect.objectContaining({ limit: 50, review: "all" }),
    );
  });

  it("uses one canonical maintenance route with separate read and maintain scope guards", async () => {
    const app = new Hono<AppEnv>();
    let grantedScopes: Set<AccessScope> = new Set(["finances:read", "finances:write"]);
    const run = {
      id,
      scope: { type: "all_outstanding" },
      status: "awaiting_agent_challenge",
      userId: id,
    };
    const payload = {
      run,
      challengeId: id,
      nextAction: {
        tool: "get_finance_ledger_challenge",
        arguments: { challengeId: id },
        reason: "Complete the challenge.",
      },
      recovery: null,
    };
    const envelope = { data: payload, outcome: "work_remaining" };
    const canonicalFinanceMaintenance = {
      maintainFinances: vi.fn(async () => envelope),
      getRun: vi.fn(async () => payload),
      history: vi.fn(async () => ({ items: [payload], nextCursor: null })),
    };
    const financeMaintenance = { startOrResume: vi.fn(), dispatchRun: vi.fn(), getRun: vi.fn() };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: grantedScopes,
        userId: id,
      });
      context.set("requestId", "request-maintenance");
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRoutes({
      app,
      canonicalFinanceMaintenance: canonicalFinanceMaintenance as never,
      financeMaintenance: financeMaintenance as unknown as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });
    const post = (input: unknown, path = "/v1/finances/maintenance") =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });

    expect((await post({ operation: "start" })).status).toBe(403);
    expect(canonicalFinanceMaintenance.maintainFinances).not.toHaveBeenCalled();
    grantedScopes = new Set(["finances:maintain"]);
    const started = await post({ operation: "start" });
    expect(started.status).toBe(200);
    // Without a memory service the start's memory section reads as null.
    await expect(started.json()).resolves.toEqual({
      ...envelope,
      data: { ...payload, memory: null },
    });
    expect(canonicalFinanceMaintenance.maintainFinances).toHaveBeenCalledWith(
      { operation: "start", scope: { type: "all_outstanding" } },
      { actorId: id, actorType: "agent", scopes: grantedScopes, userId: id },
    );
    expect((await app.request(`/v1/finances/maintenance/${id}`)).status).toBe(403);
    expect((await app.request("/v1/finances/maintenance")).status).toBe(403);
    expect(canonicalFinanceMaintenance.getRun).not.toHaveBeenCalled();
    expect(canonicalFinanceMaintenance.history).not.toHaveBeenCalled();

    grantedScopes = new Set(["finances:read", "finances:maintain", "finances:write"]);
    const resumed = await post({ operation: "resume", runId: id });
    expect(resumed.status).toBe(200);
    await expect(resumed.json()).resolves.toEqual(envelope);
    expect(canonicalFinanceMaintenance.maintainFinances).toHaveBeenLastCalledWith(
      { operation: "resume", runId: id },
      expect.objectContaining({ userId: id }),
    );
    for (const input of [
      {},
      { scope: { type: "all_outstanding" } },
      { operation: "start", scope: { type: "since", from: "2026-08-01" } },
      { operation: "start", scope: { type: "account", accountId: id } },
      { operation: "submit_judgments", runId: id, judgments: [] },
      { operation: "submit_audit", runId: id, findings: [] },
      { operation: "resume", runId: "not-an-id" },
    ])
      expect((await post(input)).status).toBe(400);
    expect(canonicalFinanceMaintenance.maintainFinances).toHaveBeenCalledTimes(2);
    expect((await post({ operation: "start" }, "/v1/finances/maintenance/protocol")).status).toBe(
      404,
    );
    expect((await app.request(`/v1/finances/maintenance/protocol/${id}`)).status).toBe(404);
    expect((await app.request("/v1/finances/maintenance/not-an-id")).status).toBe(400);
    expect((await app.request("/v1/finances/maintenance?status=agent_audit")).status).toBe(400);
    expect(canonicalFinanceMaintenance.getRun).not.toHaveBeenCalled();

    const read = await app.request(`/v1/finances/maintenance/${id}`);
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toEqual(payload);
    expect(canonicalFinanceMaintenance.getRun).toHaveBeenCalledWith(id, id);
    const history = await app.request(
      "/v1/finances/maintenance?status=awaiting_agent_challenge&limit=3",
    );
    expect(history.status).toBe(200);
    await expect(history.json()).resolves.toEqual({ items: [payload], nextCursor: null });
    expect(canonicalFinanceMaintenance.history).toHaveBeenCalledWith(id, {
      status: "awaiting_agent_challenge",
      limit: 3,
    });
    for (const method of Object.values(financeMaintenance)) expect(method).not.toHaveBeenCalled();
  });

  it("fails closed for canonical maintenance routes when their service is absent", async () => {
    const app = new Hono<AppEnv>();
    const financeMaintenance = { startOrResume: vi.fn(), getRun: vi.fn() };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read", "finances:maintain"]),
        userId: id,
      });
      context.set("requestId", "missing-canonical-maintenance");
      await next();
    });
    app.onError((error, context) => context.json({ error: error.message }, 500));
    registerFinanceRoutes({
      app,
      financeMaintenance: financeMaintenance as unknown as FinanceMaintenanceService,
      financeStatus: {} as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });
    const responses = await Promise.all([
      app.request("/v1/finances/maintenance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation: "start" }),
      }),
      app.request("/v1/finances/maintenance"),
      app.request(`/v1/finances/maintenance/${id}`),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({
        error: "The canonical Finance maintenance service is required.",
      });
    }
    expect(financeMaintenance.startOrResume).not.toHaveBeenCalled();
    expect(financeMaintenance.getRun).not.toHaveBeenCalled();
  });

  it("lists only public pending Finance questions and rejects malformed action IDs", async () => {
    const app = new Hono<AppEnv>();
    const questions = [
      {
        actionKind: "profile",
        choices: [],
        expectedAnswer: [{ name: "payAccountId", required: true, type: "string" }],
        id,
        prompt: "Choose a replacement account.",
        sourceRefs: [],
        why: "The selected account is unavailable.",
      },
    ];
    const listQuestions = vi.fn(async () => questions);
    const listReviews = vi.fn(async () => []);
    const listQuestionsPage = vi.fn(async () => ({ questions, total: 3 }));
    const listReviewsPage = vi.fn(async () => ({ reviews: [], total: 0 }));
    const listReviewQueuePage = vi.fn(async () => ({ nextOffset: 1, reviews: [], total: 2 }));
    const approve = vi.fn();
    const answerQuestion = vi.fn(async () => ({
      result: { reimbursementId: id },
      status: "applied",
    }));
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "user",
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "question-list");
      await next();
    });
    app.onError((error, context) =>
      context.json({ error: error instanceof Error ? error.message : "unknown" }, 400),
    );
    registerFinanceRoutes({
      actions: {
        answerQuestion,
        approve,
        listQuestions,
        listQuestionsPage,
        listReviews,
        listReviewsPage,
      } as never,
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: { listReviewQueuePage } as unknown as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const listed = await app.request("/v1/finances/questions?limit=2");
    expect(listed.status).toBe(200);
    // A pending page carries the total behind it.
    await expect(listed.json()).resolves.toEqual({ questions, total: 3 });
    expect(listQuestionsPage).toHaveBeenLastCalledWith(id, 2, undefined);
    const reviews = await app.request(`/v1/finances/action-reviews?limit=2&after=${id}`);
    await expect(reviews.json()).resolves.toEqual({ reviews: [], total: 0 });
    expect(listReviewsPage).toHaveBeenLastCalledWith(id, 2, id);
    // The held-review queue reports its total and continuation, never a silent cap.
    const queue = await app.request("/v1/finances/review?limit=1&offset=1");
    await expect(queue.json()).resolves.toEqual({ nextOffset: 1, reviews: [], total: 2 });
    expect(listReviewQueuePage).toHaveBeenLastCalledWith(id, {
      id: undefined,
      limit: 1,
      offset: 1,
    });
    expect((await app.request("/v1/finances/review?offset=-1")).status).toBe(400);
    expect((await app.request(`/v1/finances/review?limit=1&id=${id}`)).status).toBe(200);
    expect(listReviewQueuePage).toHaveBeenLastCalledWith(id, { id, limit: 1, offset: 0 });
    for (const [path, read] of [
      ["action-reviews", listReviews],
      ["questions", listQuestions],
    ] as const) {
      expect((await app.request(`/v1/finances/${path}?limit=1&id=${id}`)).status).toBe(200);
      expect(read).toHaveBeenLastCalledWith(id, 1, id, undefined);
      const calls = read.mock.calls.length;
      expect((await app.request(`/v1/finances/${path}?id=invalid`)).status).toBe(400);
      expect((await app.request(`/v1/finances/${path}?id=`)).status).toBe(400);
      expect(read.mock.calls).toHaveLength(calls);
    }
    const unbound = await app.request(`/v1/finances/questions/${id}/answer`, {
      body: JSON.stringify({ answer: JSON.stringify({ payAccountId: id }) }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(unbound.status).toBe(400);
    const oversizedAnswer = await app.request(`/v1/finances/questions/${id}/answer`, {
      body: JSON.stringify({ expectedQuestionRevision: "f".repeat(64), answer: "😀".repeat(2001) }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(oversizedAnswer.status).toBe(400);
    expect(answerQuestion).not.toHaveBeenCalled();
    const answered = await app.request(`/v1/finances/questions/${id}/answer`, {
      body: JSON.stringify({
        expectedQuestionRevision: "f".repeat(64),
        answer: JSON.stringify({ answer: { kind: "not_reimbursement" } }),
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(answered.status).toBe(200);
    await expect(answered.json()).resolves.toEqual({
      outcome: { result: { reimbursementId: id }, status: "applied" },
    });
    expect(answerQuestion).toHaveBeenCalledWith(
      id,
      JSON.stringify({ answer: { kind: "not_reimbursement" } }),
      expect.objectContaining({
        requestId: "question-list",
        expectedQuestionRevision: "f".repeat(64),
      }),
    );
    expect(
      (await app.request("/v1/finances/action-reviews/not-an-id/approve", { method: "POST" }))
        .status,
    ).toBe(400);
    expect(approve).not.toHaveBeenCalled();
    const approved = await app.request(`/v1/finances/action-reviews/${id}/approve`, {
      method: "POST",
    });
    expect(approved.status).toBe(200);
    expect(approve).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ requestId: "question-list" }),
    );
  });

  it("fails closed when a Finance mutation route has no action service", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read", "finances:write"]),
        userId: id,
      });
      context.set("requestId", "missing-actions");
      await next();
    });
    app.onError((error, context) =>
      context.json({ error: error instanceof Error ? error.message : "unknown" }, 500),
    );
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const response = await app.request("/v1/finances/budgets", {
      body: JSON.stringify({ category: "Housing", limit: 2_000, month: "2026-08" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining("required"),
    });
  });

  it("returns an authoritative Finance snapshot from a single status read", async () => {
    const app = new Hono<AppEnv>();
    const getFinanceStatus = vi.fn(async () => ({
      asOf: "2026-08-28T12:00:00.000Z",
      details: {
        accounts: {
          blocked: 0,
          current: 2,
          retrying: 0,
          stale: 0,
          items: [],
          semantics: {
            excludedAccountIds: [],
            possibleDuplicateGroups: [],
            trustworthy: true,
            unresolvedOwnershipAccountIds: [],
          },
        },
        budget: { month: "2026-08" },
        closeReadiness: {
          missingProvenance: 0,
          possibleDuplicates: 0,
          reconciledThrough: "2026-08-27",
          uncategorized: 0,
          unmatchedTransfers: 0,
        },
        month: { spending: 2_000 },
        plan: { capacity: 1_000 },
        review: { total: 0 },
        wealth: { cash: 12_000, debt: 2_000, investments: 10_000, netWorth: 20_000 },
      },
      freshness: { blockers: [], observedAt: "2026-08-28T12:00:00.000Z", state: "current" },
      recommendedNextOperation: null,
      work: { awaitingInput: 0 },
    }));
    const getFinanceBudget = vi.fn();
    const getWealthSummary = vi.fn();
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read"]),
        userId: id,
      });
      context.set("requestId", "snapshot");
      await next();
    });
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: { getFinanceStatus } as unknown as FinanceStatusService,
      finances: { getFinanceBudget, getWealthSummary } as unknown as ReturnType<
        typeof createFinanceService
      >,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const response = await app.request("/v1/finances/snapshot");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { cash: 12_000, netWorth: 20_000 },
      presentation: { kind: "finance_snapshot", trust: { trustworthy: true } },
    });
    expect(getFinanceStatus).toHaveBeenCalledWith(id, { type: "all_outstanding" });
    expect(getFinanceBudget).not.toHaveBeenCalled();
    expect(getWealthSummary).not.toHaveBeenCalled();
  });

  it("keeps the raw period review while exposing its exact presentation route", async () => {
    const app = new Hono<AppEnv>();
    const review = {
      cutoff: "2026-08-28T12:00:00.000Z",
      id,
      monitoring: { href: `/finances/reviews/${id}`, responsibility: "Review changes." },
      period: { end: "2026-08-28", start: "2026-08-01" },
      recommendations: [],
      status: "completed",
      work: { approvals: 0, exceptions: 0, questions: 0, rulesAndActions: 1 },
    };
    const getOwned = vi.fn(async () => review);
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set(["finances:read"]),
        userId: id,
      });
      context.set("requestId", "period-presentation");
      await next();
    });
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financePeriodReviews: { getOwned } as unknown as FinancePeriodReviewService,
      financeStatus: { getFinanceStatus: vi.fn() } as unknown as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
    });

    const presented = await app.request(`/v1/finances/period-reviews/${id}/presentation`);
    const raw = await app.request(`/v1/finances/period-reviews/${id}`);

    expect(presented.status).toBe(200);
    await expect(presented.json()).resolves.toMatchObject({
      data: review,
      presentation: { kind: "finance_period_verification" },
    });
    await expect(raw.json()).resolves.toEqual({ review });
    expect(getOwned).toHaveBeenCalledTimes(2);
  });
});

it("creates categories only for the authenticated human with write access", async () => {
  const app = new Hono<AppEnv>();
  let actorType: "user" | "agent" = "user";
  let scopes = new Set<AccessScope>(["finances:write"]);
  const createCategory = vi.fn().mockResolvedValue({ id, name: "Hobbies" });
  app.use("*", async (context, next) => {
    context.set("principal", { actorId: id, actorType, scopes, userId: id });
    context.set("requestId", "category-create");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceRoutes({
    app,
    finances: { createCategory } as unknown as ReturnType<typeof createFinanceService>,
    financeMaintenance: {} as FinanceMaintenanceService,
    financeStatus: {} as FinanceStatusService,
    mutationContext: (context) => ({
      principal: context.get("principal"),
      requestId: context.get("requestId"),
    }),
  });
  const send = (body: unknown) =>
    app.request("/v1/finances/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  expect((await send({ name: "  Hobbies  " })).status).toBe(200);
  expect(createCategory).toHaveBeenCalledWith(
    { name: "Hobbies" },
    expect.objectContaining({ principal: expect.objectContaining({ userId: id }) }),
  );
  expect((await send({ name: " " })).status).toBe(400);
  expect((await send({ name: "Hobbies", userId: "foreign" })).status).toBe(400);
  actorType = "agent";
  expect((await send({ name: "Hobbies" })).status).toBe(403);
  actorType = "user";
  scopes = new Set(["finances:read"]);
  expect((await send({ name: "Hobbies" })).status).toBe(403);
  expect(createCategory).toHaveBeenCalledTimes(1);
});

describe("finance routes with absent optional services", () => {
  const otherId = "22222222-2222-4222-8222-222222222222";
  const build = (
    overrides: Partial<Parameters<typeof registerFinanceRoutes>[0]> = {},
    actorType: "user" | "agent" = "user",
  ) => {
    const app = new Hono<AppEnv>();
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType,
        scopes: new Set<AccessScope>([
          "finances:read",
          "finances:write",
          "finances:maintain",
          "finances:execute",
        ]),
        userId: id,
      });
      context.set("requestId", "absent-services");
      await next();
    });
    app.onError((error, context) =>
      error instanceof AppError || error instanceof ZodError
        ? errorResponse(error, context)
        : context.json({ error: error.message }, 500),
    );
    registerFinanceRoutes({
      app,
      financeMaintenance: {} as FinanceMaintenanceService,
      financeStatus: {} as FinanceStatusService,
      finances: {} as ReturnType<typeof createFinanceService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
      ...overrides,
    });
    return app;
  };
  const json = (body: unknown, method = "POST") => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  it("refuses source admission with a conflict when the action service is absent", async () => {
    const response = await build().request("/v1/finances/provider-transaction-evidence/admit", {
      ...json({ idempotencyKey: "absent", targets: [] }),
      headers: {
        "content-type": "application/json",
        authorization: "Session synthetic-session",
      },
    });
    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "conflict", message: "Finance action service is unavailable." },
    });
  });

  it("fails closed for every optional Finance service that is not registered", async () => {
    const app = build();
    const expectations: Array<[Response, string]> = [
      [
        await app.request("/v1/finances/budget-policies"),
        "Finance budget policy service is unavailable.",
      ],
      [
        await app.request(`/v1/finances/contextual-questions/${id}`),
        "Finance contextual question service is unavailable.",
      ],
      [
        await app.request("/v1/finances/position?from=2026-08-01&through=2026-08-31"),
        "Finance position service is unavailable.",
      ],
      [
        await app.request(`/v1/finances/maintenance/challenges/${id}`),
        "Finance challenge service is unavailable.",
      ],
      [
        await app.request(`/v1/finances/maintenance/challenges/${id}/submit`, json({})),
        "Finance challenge service is unavailable.",
      ],
      [
        await app.request(`/v1/finances/period-reviews/${id}/presentation`),
        "Finance period reviews are unavailable.",
      ],
      [
        await app.request(`/v1/finances/period-reviews/${id}`),
        "Finance period reviews are unavailable.",
      ],
    ];
    for (const [response, message] of expectations) {
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({ error: message });
    }
  });

  it("refuses database-backed Finance mutations when database access is absent", async () => {
    const createPolicy = vi.fn();
    const response = await build({
      financeBudgetPolicies: { createPolicy } as unknown as ReturnType<
        typeof createFinanceBudgetPolicyService
      >,
    }).request("/v1/finances/budget-policies", json({}));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Finance database access is unavailable.",
    });
    expect(createPolicy).not.toHaveBeenCalled();
  });

  it("defaults the budget policy page size when no limit is supplied", async () => {
    const listPolicies = vi.fn(async () => []);
    const response = await build({
      financeBudgetPolicies: { listPolicies } as unknown as ReturnType<
        typeof createFinanceBudgetPolicyService
      >,
    }).request("/v1/finances/budget-policies");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ policies: [] });
    expect(listPolicies).toHaveBeenCalledWith(id, { limit: 50 });
  });

  it("rejects a ledger challenge whose body names a different challenge than the path", async () => {
    const submit = vi.fn();
    const response = await build({
      financeChallenges: { submit } as unknown as NonNullable<
        Parameters<typeof registerFinanceRoutes>[0]["financeChallenges"]
      >,
    }).request(
      `/v1/finances/maintenance/challenges/${id}/submit`,
      json({
        candidateRevision: `sha256:${"a".repeat(64)}`,
        challengeId: otherId,
        checked: [...financeLedgerChallengeChecks],
        findings: [],
        reviewedItemIds: [],
        rubricVersion: "finance-ledger-challenge-v1",
      }),
    );
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "The Finance challenge path and body do not match.",
    });
    expect(submit).not.toHaveBeenCalled();
  });

  it("returns 200 when a budget plan is applied without review", async () => {
    const performDirect = vi.fn(async () => ({ status: "applied", result: { month: "2026-08" } }));
    const response = await build({
      actions: { performDirect } as unknown as ReturnType<typeof createFinanceActionService>,
    }).request(
      "/v1/finances/budget-plan",
      json(
        { allocations: [{ categoryId: id, limit: 1 }], month: "2026-08", rationale: "Plan." },
        "PUT",
      ),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "applied",
      result: { month: "2026-08" },
    });
  });

  it("parses account filters as absent, empty or listed for schedule and cashflow reads", async () => {
    const listFinanceRecurringOccurrences = vi.fn(async () => ({ ok: "occurrences" }));
    const listFinanceBalanceBases = vi.fn(async () => ({ ok: "bases" }));
    const listFinanceBalanceBasisSources = vi.fn(async () => ({ ok: "sources" }));
    const listFinanceCashflowSources = vi.fn(async () => ({ ok: "cashflow" }));
    const getFinanceCashflowProjection = vi.fn(async () => ({ ok: "projection" }));
    const app = build({
      finances: {
        getFinanceCashflowProjection,
        listFinanceBalanceBases,
        listFinanceBalanceBasisSources,
        listFinanceCashflowSources,
        listFinanceRecurringOccurrences,
      } as unknown as ReturnType<typeof createFinanceService>,
    });
    const range = "from=2026-08-01&to=2026-08-31";
    for (const suffix of ["", "&accountIds=", `&accountIds=${id},${otherId}`]) {
      expect(
        (await app.request(`/v1/finances/recurring-occurrences?${range}${suffix}`)).status,
      ).toBe(200);
      expect((await app.request(`/v1/finances/cashflow-sources?${range}${suffix}`)).status).toBe(
        200,
      );
      expect((await app.request(`/v1/finances/cashflow-projection?${range}${suffix}`)).status).toBe(
        200,
      );
      expect((await app.request(`/v1/finances/balance-bases?${suffix.slice(1)}`)).status).toBe(200);
      expect(
        (await app.request(`/v1/finances/balance-basis-sources?${suffix.slice(1)}`)).status,
      ).toBe(200);
    }
    const range0 = { from: "2026-08-01", to: "2026-08-31" };
    expect(listFinanceRecurringOccurrences.mock.calls).toEqual([
      [id, range0],
      [id, { ...range0, accountIds: [] }],
      [id, { ...range0, accountIds: [id, otherId] }],
    ]);
    expect(listFinanceCashflowSources.mock.calls).toEqual(
      listFinanceRecurringOccurrences.mock.calls,
    );
    expect(getFinanceCashflowProjection.mock.calls).toEqual([
      [id, { ...range0, selectedIncomeStreamId: null }],
      [id, { ...range0, selectedIncomeStreamId: null, accountIds: [] }],
      [id, { ...range0, selectedIncomeStreamId: null, accountIds: [id, otherId] }],
    ]);
    expect(listFinanceBalanceBases.mock.calls).toEqual([
      [id, undefined],
      [id, []],
      [id, [id, otherId]],
    ]);
    expect(listFinanceBalanceBasisSources.mock.calls).toEqual([
      [id, {}],
      [id, { accountIds: [] }],
      [id, { accountIds: [id, otherId] }],
    ]);
    const selected = await app.request(
      `/v1/finances/cashflow-projection?${range}&selectedIncomeStreamId=${otherId}`,
    );
    expect(selected.status).toBe(200);
    expect(getFinanceCashflowProjection).toHaveBeenLastCalledWith(id, {
      ...range0,
      selectedIncomeStreamId: otherId,
    });
  });
});

it("permits Finance read without Mail and demands separate scope on receipt search", async () => {
  const app = new Hono<AppEnv>();
  const scopes = new Set<AccessScope>(["finances:read"]);
  app.use("*", async (c, next) => {
    c.set("principal", { actorId: id, actorType: "user", userId: id, scopes });
    await next();
  });
  app.onError(errorResponse);
  const reviewReceipt = vi.fn(async () => ({}));
  registerFinanceRoutes({
    app,
    finances: { reviewReceipt } as unknown as ReturnType<typeof createFinanceService>,
    financeMaintenance: {} as FinanceMaintenanceService,
    financeStatus: {} as FinanceStatusService,
    mutationContext: (c) => ({ principal: c.get("principal"), requestId: "receipt" }),
  });
  const call = (searchMail: boolean) =>
    app.request(`/v1/finances/transactions/${id}/receipt-review`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ searchMail, mailAccountIds: [id] }),
    });
  const response = await call(false);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await call(true)).status).toBe(403);
  scopes.add("mail:read");
  expect((await call(true)).status).toBe(200);
  scopes.delete("finances:read");
  expect((await call(false)).status).toBe(403);
  expect(reviewReceipt).toHaveBeenCalledTimes(2);
});
