import type { FinanceBudgetReadResult } from "@personal-os/domain";
import { expectTypeOf } from "vitest";
import { createApiClient } from "../client.js";
import { createFinanceApi, type FinanceRequest } from "./finances.js";

describe("Finance position client", () => {
  it("maps bounded scopes without adding tenant identity", async () => {
    const position = { revision: "position-1" };
    const leftToSpend = { amountCents: 42_000, untilDate: "2026-09-30", unavailableReason: null };
    const request = vi.fn(async () => ({ position, leftToSpend })) as unknown as FinanceRequest;
    const api = createFinanceApi(request);

    await expect(
      api.getFinancePosition({
        accountIds: [
          "11111111-1111-4111-8111-111111111111",
          "22222222-2222-4222-8222-222222222222",
        ],
        from: "2026-09-01",
        through: "2026-09-30",
      }),
    ).resolves.toEqual({ ...position, leftToSpend });
    await api.getFinancePosition({ accountIds: [], from: "2026-09-01", through: "2026-09-30" });

    expect(vi.mocked(request).mock.calls).toEqual([
      [
        "/v1/finances/position?from=2026-09-01&through=2026-09-30&accountIds=11111111-1111-4111-8111-111111111111%2C22222222-2222-4222-8222-222222222222",
      ],
      ["/v1/finances/position?from=2026-09-01&through=2026-09-30&accountIds="],
    ]);
  });
});

describe("Finance budget policy client", () => {
  it("maps every human management operation onto the budget policy route family", async () => {
    const record = {
      executionAvailable: false,
      executionUnavailableReasons: ["authority_not_wired", "position_commit_fence_not_wired"],
    };
    const request = vi.fn(async (path: string) => {
      if (path.includes("/previews/")) return { preview: record };
      if (path.endsWith("/previews")) return { preview: record };
      if (path.includes("/proposals")) return { proposal: record };
      if (path.endsWith("/preview")) return { evaluation: record };
      if (path.endsWith("/baselines")) return { baseline: record };
      if (path.includes("?")) return { policies: [record] };
      return { policy: record };
    }) as unknown as FinanceRequest;
    const finances = createFinanceApi(request);

    await expect(
      finances.listFinanceBudgetPolicies({ beforeId: "before/id", limit: 25 }),
    ).resolves.toEqual([record]);
    await expect(finances.getFinanceBudgetPolicy("policy/id")).resolves.toEqual(record);
    await expect(finances.createFinanceBudgetPolicy({} as never)).resolves.toEqual(record);
    await expect(finances.reviseFinanceBudgetPolicy("policy/id", {} as never)).resolves.toEqual(
      record,
    );
    await expect(finances.disableFinanceBudgetPolicy("policy/id", {} as never)).resolves.toEqual(
      record,
    );
    await expect(finances.designateFinanceBudgetBaseline({} as never)).resolves.toEqual(record);
    await expect(finances.previewFinanceBudgetPolicy({} as never)).resolves.toEqual(record);
    await expect(finances.createFinanceBudgetRevisionProposal({} as never)).resolves.toEqual(
      record,
    );
    await expect(finances.getFinanceBudgetRevisionProposal("proposal/id")).resolves.toEqual(record);
    await expect(
      finances.withdrawFinanceBudgetRevisionProposal("proposal/id", {} as never),
    ).resolves.toEqual(record);
    await expect(
      finances.saveFinanceBudgetPolicyPreview("proposal/id", {} as never),
    ).resolves.toEqual(record);
    await expect(
      finances.getFinanceBudgetPolicyPreview("proposal/id", "preview/id"),
    ).resolves.toEqual(record);

    expect(vi.mocked(request).mock.calls).toEqual([
      ["/v1/finances/budget-policies?limit=25&beforeId=before%2Fid"],
      ["/v1/finances/budget-policies/policy%2Fid"],
      ["/v1/finances/budget-policies", { body: "{}", method: "POST" }],
      ["/v1/finances/budget-policies/policy%2Fid/revisions", { body: "{}", method: "POST" }],
      ["/v1/finances/budget-policies/policy%2Fid/disable", { body: "{}", method: "POST" }],
      ["/v1/finances/budget-policies/baselines", { body: "{}", method: "POST" }],
      ["/v1/finances/budget-policies/preview", { body: "{}", method: "POST" }],
      ["/v1/finances/budget-policies/proposals", { body: "{}", method: "POST" }],
      ["/v1/finances/budget-policies/proposals/proposal%2Fid"],
      [
        "/v1/finances/budget-policies/proposals/proposal%2Fid/withdraw",
        { body: "{}", method: "POST" },
      ],
      [
        "/v1/finances/budget-policies/proposals/proposal%2Fid/previews",
        { body: "{}", method: "POST" },
      ],
      ["/v1/finances/budget-policies/proposals/proposal%2Fid/previews/preview%2Fid"],
    ]);
  });
});

describe("contextual question client", () => {
  it("preserves canonical references and encodes the real creation and answer routes", async () => {
    const unavailable = {
      state: "unavailable",
      reasonCode: "producer_not_registered",
      retryable: false,
    };
    const request = vi.fn(async () => unavailable) as unknown as FinanceRequest;
    const api = createFinanceApi(request);
    await expect(
      api.createFinanceContextualQuestion("transaction/id", {
        operationId: "11111111-1111-4111-8111-111111111111",
      }),
    ).resolves.toEqual(unavailable);
    await expect(api.getFinanceContextualQuestion("question/id")).resolves.toEqual(unavailable);
    expect(vi.mocked(request).mock.calls).toEqual([
      [
        "/v1/finances/transactions/transaction%2Fid/contextual-question",
        {
          method: "POST",
          body: JSON.stringify({ operationId: "11111111-1111-4111-8111-111111111111" }),
        },
      ],
      ["/v1/finances/contextual-questions/question%2Fid"],
    ]);
  });
  it("sends the exact canonical answer without converting opaque revisions", async () => {
    const request = vi.fn(async () => ({ state: "accepted" })) as unknown as FinanceRequest;
    const answer = {
      operationId: "11111111-1111-4111-8111-111111111111",
      work: {
        domain: "finances" as const,
        kind: "question" as const,
        id: "22222222-2222-4222-8222-222222222222",
        revision: "9007199254740993",
        actionRevision: "1",
      },
      text: "Lunch",
      source: { kind: "app" as const, messageId: null },
    };
    await createFinanceApi(request).answerFinanceContextualQuestion(answer);
    expect(request).toHaveBeenCalledWith("/v1/finances/contextual-questions/answer", {
      method: "POST",
      body: JSON.stringify(answer),
    });
  });
});

it("reads Finance configuration without a mutation or tenant parameter", async () => {
  const request = vi.fn().mockResolvedValue({ profile: { state: "loaded", value: null } });
  await createFinanceApi(request as FinanceRequest).getFinanceConfiguration();
  expect(request).toHaveBeenCalledExactlyOnceWith("/v1/finances/configuration");
});

it("encodes exact Spending all/none/uncategorized scopes and validates response", async () => {
  const request = vi.fn().mockResolvedValue({ spending: { invalid: true } });
  const api = createFinanceApi(request as FinanceRequest);
  const base = {
    scope: {
      from: "2026-03-07",
      through: "2026-03-09",
      timezone: "America/New_York",
      accountIds: [] as string[] | null,
      categoryIds: [null, "food"],
      basis: "personal_cost" as const,
      includePending: false,
      subtractRefunds: true,
    },
    grouping: "auto" as const,
    includeUncategorized: true,
  };
  await expect(api.getFinanceSpending(base)).rejects.toThrow();
  let params = new URL(request.mock.calls[0]?.[0] as string, "http://localhost").searchParams;
  expect(params.get("accountIdsSelection")).toBe("none");
  expect(params.getAll("categoryIds")).toEqual(["uncategorized", "food"]);
  expect(params.has("userId")).toBe(false);
  await expect(
    api.getFinanceSpending({ ...base, scope: { ...base.scope, accountIds: null } }),
  ).rejects.toThrow();
  params = new URL(request.mock.calls[1]?.[0] as string, "http://localhost").searchParams;
  expect(params.get("accountIdsSelection")).toBe("all");
});

it("posts bounded exact Spending filters without granting tenant authority", async () => {
  const query = {
    scope: {
      from: "2026-03-07",
      through: "2026-03-09",
      timezone: "America/New_York",
      accountIds: null,
      categoryIds: null,
      basis: "personal_cost" as const,
      includePending: true,
      subtractRefunds: true,
    },
    grouping: "auto" as const,
    includeUncategorized: true,
  };
  const filter = {
    query,
    referenceRevision: "a".repeat(64),
    groupId: null,
    from: query.scope.from,
    through: query.scope.through,
  };
  const response = {
    items: [],
    nextCursor: null,
    referenceRevision: filter.referenceRevision,
    totalTransactions: 0,
    netCents: 0,
    scope: query.scope,
    contributions: [],
  };
  const request = vi.fn().mockResolvedValue(response);
  await expect(
    createFinanceApi(request as FinanceRequest).listFinanceSpendingTransactions(
      filter,
      undefined,
      50,
    ),
  ).resolves.toEqual(response);
  expect(request).toHaveBeenCalledWith("/v1/finances/spending/transactions", {
    method: "POST",
    body: JSON.stringify({ filter, limit: 50 }),
  });
  request.mockResolvedValue({ items: [] });
  await expect(
    createFinanceApi(request as FinanceRequest).listFinanceSpendingTransactions(filter),
  ).rejects.toThrow();
});

describe("Finance budget approval readiness client", () => {
  it("exposes the additive readiness contract through the composed HTTP client", async () => {
    const value: FinanceBudgetReadResult = {
      schemaVersion: 1,
      data: null,
      changes: [],
      outcome: "completed",
      communication: {
        headline: "Create a proposal",
        optionalDetails: [],
        requiredDisclosures: [],
      },
      remainingWork: { categories: [], count: 0 },
      approvalReadiness: {
        ready: false,
        code: "no_budget",
        recovery: "create_proposal",
        message: "Create a proposal",
        budgetVersionId: null,
        latestBudgetVersionId: null,
        currentProfileVersionId: null,
      },
    };
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(value));
    const api = createApiClient({ baseUrl: "https://example.test", token: "test-token", fetch });
    expectTypeOf<
      Awaited<ReturnType<typeof api.getFinanceBudget>>
    >().toEqualTypeOf<FinanceBudgetReadResult>();
    expect(await api.getFinanceBudget()).toEqual(value);
    expect(await api.getFinanceBudget("plan/id &")).toEqual(value);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "https://example.test/v1/finances/budget-plans",
      "https://example.test/v1/finances/budget-plans?planId=plan%2Fid%20%26",
    ]);
  });
});

describe("Finance query shaping", () => {
  function recorder(result: unknown = {}) {
    return vi.fn(
      async (_path: string, _init?: RequestInit) => result,
    ) as unknown as FinanceRequest & ReturnType<typeof vi.fn>;
  }

  it("omits absent filters and keeps provided ones on list routes", async () => {
    const request = recorder({ items: [], nextCursor: null, proposals: [] });
    const api = createFinanceApi(request);

    await api.listFinanceBalanceBases();
    await api.listFinanceBalanceBases(["a", "b"]);
    await api.listFinanceBalanceBasisSources();
    await api.listFinanceBalanceBasisSources({ accountIds: ["a"] });
    await api.listFinanceAccounts({ status: undefined } as never);
    await api.listFinanceReviewHistory();
    await api.listFinanceReviewHistory({ cursor: "next", limit: 5 });
    await api.getFinanceMaintenanceHistory({ cursor: undefined, limit: 3 } as never);
    await api.listFinanceTransactions({ accountId: undefined, limit: 10 } as never);
    await expect(api.proposeFinanceCategorizations({ limit: undefined } as never)).resolves.toEqual(
      { items: [], nextCursor: null },
    );

    expect(vi.mocked(request).mock.calls.map(([path]) => path)).toEqual([
      "/v1/finances/balance-bases?",
      "/v1/finances/balance-bases?accountIds=a%2Cb",
      "/v1/finances/balance-basis-sources?",
      "/v1/finances/balance-basis-sources?accountIds=a",
      "/v1/finances/accounts",
      "/v1/finances/inbox/history",
      "/v1/finances/inbox/history?limit=5&cursor=next",
      "/v1/finances/maintenance?limit=3",
      "/v1/finances/transactions?limit=10",
      "/v1/finances/categorizations/propose",
    ]);
  });

  it("sends the spending cursor only when continuing a page", async () => {
    const request = recorder({ items: [], nextCursor: null });
    const api = createFinanceApi(request);
    const filter = {} as never;
    await api.listFinanceSpendingTransactions(filter, "cursor-2", 10).catch(() => undefined);
    await api.listFinanceSpendingTransactions(filter).catch(() => undefined);
    expect(vi.mocked(request).mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual(
      [
        { filter: {}, cursor: "cursor-2", limit: 10 },
        { filter: {}, limit: 50 },
      ],
    );
  });

  it("encodes each maintenance scope onto the status route", async () => {
    const failure = new Error("stop after request");
    const request = vi.fn(async () => {
      throw failure;
    }) as unknown as FinanceRequest;
    const api = createFinanceApi(request);
    await expect(api.getFinanceStatus()).rejects.toBe(failure);
    await expect(api.getFinanceStatus({ type: "all_outstanding" } as never)).rejects.toBe(failure);
    await expect(
      api.getFinanceStatus({ type: "window", start: "2026-09-01", end: "2026-09-30" } as never),
    ).rejects.toBe(failure);
    await expect(
      api.getFinanceStatus({ type: "entity", entityType: "account", id: "acct/1" } as never),
    ).rejects.toBe(failure);
    await expect(api.getFinanceLedgerChallenge("challenge/1", "page 2")).rejects.toBe(failure);
    await expect(api.getFinanceLedgerChallenge("challenge/1")).rejects.toBe(failure);
    expect(vi.mocked(request).mock.calls.map(([path]) => path)).toEqual([
      "/v1/finances/status",
      "/v1/finances/status",
      "/v1/finances/status?start=2026-09-01&end=2026-09-30",
      "/v1/finances/status?entityType=account&targetId=acct%2F1",
      "/v1/finances/maintenance/challenges/challenge%2F1?cursor=page%202",
      "/v1/finances/maintenance/challenges/challenge%2F1",
    ]);
  });
});

describe("Finance unfiltered reads and admission outcomes", () => {
  it("requests unfiltered history and transactions without a query string", async () => {
    const request = vi.fn(async () => ({
      items: [],
      nextCursor: null,
    })) as unknown as FinanceRequest;
    const api = createFinanceApi(request);
    await api.getFinanceMaintenanceHistory();
    await api.listFinanceTransactions();
    await api.getFinanceCashflowProjection({
      from: "2026-09-01",
      to: "2026-09-30",
      selectedIncomeStreamId: "stream/1",
    } as never);
    expect(vi.mocked(request).mock.calls.map(([path]) => path)).toEqual([
      "/v1/finances/maintenance",
      "/v1/finances/transactions",
      "/v1/finances/cashflow-projection?from=2026-09-01&to=2026-09-30&selectedIncomeStreamId=stream%2F1",
    ]);
  });

  it("fails when source admission does not report an applied result", async () => {
    const request = vi.fn(async () => ({
      status: "pending",
      result: null,
    })) as unknown as FinanceRequest;
    await expect(
      createFinanceApi(request).admitFinanceProviderSourceFacts({
        idempotencyKey: "admit-1",
        targets: [
          {
            transactionId: "11111111-1111-4111-8111-111111111111",
            expectedTransactionRevision: "3",
            expectedAccountRevision: "7",
          },
        ],
      }),
    ).rejects.toThrow("Source admission did not complete.");
    expect(vi.mocked(request)).toHaveBeenCalledWith(
      "/v1/finances/provider-transaction-evidence/admit",
      expect.objectContaining({ method: "POST" }),
    );
  });
});

describe("Finance guarded requests", () => {
  it("encodes follow-up cursors separately from exact question and approval targets", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ questions: [{ id: "q" }] })
      .mockResolvedValueOnce({ reviews: [{ id: "r" }] })
      .mockResolvedValueOnce({ proof: "manifest" });
    const api = createFinanceApi(request);
    await expect(api.listFinanceQuestions(50, undefined, "p/+")).resolves.toEqual([{ id: "q" }]);
    await expect(api.listFinanceActionReviews(50, undefined, "p/+")).resolves.toEqual([
      { id: "r" },
    ]);
    await expect(api.getFinanceReviewManifest("r/1", "c?=")).resolves.toEqual({
      proof: "manifest",
    });
    expect(request.mock.calls).toEqual([
      ["/v1/finances/questions?limit=50&after=p%2F%2B"],
      ["/v1/finances/action-reviews?limit=50&after=p%2F%2B"],
      ["/v1/finances/action-reviews/r%2F1/manifest?cursor=c%3F%3D"],
    ]);
  });
  it("keeps recoverable bank receipts separate from reconnect and export evidence", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce([{ id: "saved" }])
      .mockResolvedValueOnce({ authorizationVerified: true })
      .mockResolvedValueOnce({ revision: "preview", directionRepairs: 1 })
      .mockResolvedValueOnce({ statements: [], next: null });
    const api = createFinanceApi(request);
    const accountId = "checking/2";
    const file = { accountId, csv: "date,amount\n2026-09-01,5.00", provider: "venmo" as const };
    const statement = { action: "list" as const, accountId, before: "previous" };
    await expect(api.listRecoverableFinanceConnections()).resolves.toEqual([{ id: "saved" }]);
    await expect(api.completePlaidReconnect(accountId, "same-attempt")).resolves.toEqual({
      authorizationVerified: true,
    });
    await expect(api.previewFinanceImport(file)).resolves.toMatchObject({ directionRepairs: 1 });
    await expect(api.manageFinanceStatementCoverage(statement)).resolves.toMatchObject({
      statements: [],
    });
    expect(request.mock.calls).toEqual([
      ["/v1/finances/account-connections"],
      [
        "/v1/finances/accounts/checking%2F2/reconnect",
        { method: "POST", body: JSON.stringify({ idempotencyKey: "same-attempt" }) },
      ],
      [
        "/v1/finances/accounts/checking%2F2/import/preview",
        { method: "POST", body: JSON.stringify(file) },
      ],
      ["/v1/finances/spending/statements", { method: "POST", body: JSON.stringify(statement) }],
    ]);
  });
  it("rejects incomplete baseline evidence and sends only a reviewed fingerprint for confirmation", async () => {
    const missing = {
      state: "unavailable",
      reason: "baseline_missing",
      qualificationRequired: true,
      candidates: [],
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(missing)
      .mockResolvedValueOnce({ fingerprint: "missing snapshot" })
      .mockResolvedValueOnce(missing);
    const api = createFinanceApi(request);
    const prepare = {
      month: "2026-09",
      currency: "USD",
      timezone: "America/New_York",
      accountIds: ["11111111-1111-4111-8111-111111111111"],
      budgetVersionId: "22222222-2222-4222-8222-222222222222",
      idempotencyKey: "prepare",
    };
    const confirm = {
      reviewId: "33333333-3333-4333-8333-333333333333",
      expectedFingerprint: "b".repeat(64),
      idempotencyKey: "confirm",
    };
    await expect(api.getFinanceBudgetBaselineQualification(prepare.month)).resolves.toEqual(
      missing,
    );
    await expect(api.prepareFinanceBudgetBaselineQualification(prepare)).rejects.toMatchObject({
      name: "ZodError",
    });
    expect(request).toHaveBeenCalledTimes(2);
    await expect(api.confirmFinanceBudgetBaselineQualification(confirm)).resolves.toEqual(missing);
    const root = "/v1/finances/budget-baselines/qualification";
    expect(request.mock.calls).toEqual([
      [`${root}?month=2026-09`],
      [`${root}/prepare`, { method: "POST", body: JSON.stringify(prepare) }],
      [`${root}/confirm`, { method: "POST", body: JSON.stringify(confirm) }],
    ]);
  });
  it("does not turn all outstanding work into a narrower status query", async () => {
    const request = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(
      createFinanceApi(request).getFinanceStatus({ type: "all_outstanding" }),
    ).rejects.toThrow("offline");
    expect(request).toHaveBeenCalledExactlyOnceWith("/v1/finances/status");
  });
});

describe("Finance reads with optional filters", () => {
  it("adds only the filters that were given", async () => {
    const paths: string[] = [];
    const request = (async (path: string) => {
      paths.push(path);
      return {
        budgets: [],
        policies: [],
        proposals: [],
        nextCursor: null,
        reviews: [],
        diagnosis: {},
      };
    }) as unknown as FinanceRequest;
    const api = createFinanceApi(request);
    await api.getFinanceBudgetStatus();
    await api.getFinanceBudgetStatus("2026-12");
    await api.listFinanceBudgetPolicies();
    await api.listFinanceBudgetPolicies({ limit: 5, beforeId: "last" });
    await api.findFinanceStaleBalances();
    await api.listFinanceActionReviews();
    await api.listFinanceActionReviews(5, "one two", "last");
    await api.listFinanceActionReviewsPage();
    await api.listFinanceActionReviewsPage({ limit: 5, after: "last" });
    await api.approveFinanceActionReview("review");
    await api.approveFinanceActionReview("review", "proof");
    expect(paths).toEqual([
      "/v1/finances/budgets/status",
      "/v1/finances/budgets/status?month=2026-12",
      "/v1/finances/budget-policies?limit=50",
      "/v1/finances/budget-policies?limit=5&beforeId=last",
      "/v1/finances/diagnostics/stale-balances?thresholdDays=3",
      "/v1/finances/action-reviews?limit=50",
      "/v1/finances/action-reviews?limit=5&id=one%20two&after=last",
      "/v1/finances/action-reviews?limit=50",
      "/v1/finances/action-reviews?limit=5&after=last",
      "/v1/finances/action-reviews/review/approve",
      "/v1/finances/action-reviews/review/approve",
    ]);
  });
});
