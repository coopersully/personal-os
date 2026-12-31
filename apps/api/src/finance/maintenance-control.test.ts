import { financePositionFactNames } from "@personal-os/domain";
import { createFinanceMaintenanceService } from "./maintenance-service.js";

const hostBinding = {
  automationScheduleId: "00000000-0000-4000-8000-0000000000a1",
  authorizationConnectionId: "00000000-0000-4000-8000-0000000000a2",
};

function fixture() {
  const id = "11111111-1111-4111-8111-111111111111";
  const revision = `sha256:${"a".repeat(64)}`;
  const fence = {
    currentActorId: id,
    bindingRevision: "3",
    candidateId: id,
    candidateRevision: revision,
  };
  const run = {
    id,
    userId: id,
    domain: "finances",
    scope: { type: "all_outstanding" },
    rulebookVersion: revision,
    status: "running",
    checkpoint: { phase: "challenge", candidateId: id, revision },
  };
  const fact = { quality: "verified", reasons: [], cents: 100, currency: "USD", sources: [] };
  const position = {
    revision,
    scope: { accountIds: [], from: "2026-10-01", through: "2026-10-31" },
    ...Object.fromEntries(financePositionFactNames.map((name) => [name, fact])),
  };
  const checkpoint = {
    revision,
    scope: position.scope,
    facts: Object.fromEntries(
      financePositionFactNames.map((name) => [name, { quality: "verified", reasons: [] }]),
    ),
  };
  const budget = {
    positionRevision: revision,
    state: "not_applicable",
    reasonCode: null,
    evaluations: [],
  };
  const records: Array<{ step: string; status: string; result: unknown }> = [
    {
      step: "budget_and_health_projection",
      status: "completed",
      result: { position: checkpoint, budget },
    },
    {
      step: "challenge_resolve",
      status: "completed",
      result: { candidateId: id, candidateRevision: revision, questions: 1 },
    },
  ];
  const forbidden = vi.fn(async () => {
    throw new Error(
      "Economic/source/question work must not execute during committed control completion",
    );
  });
  const health = vi.fn(async () => ({ refreshed: true }));
  const period = vi.fn(async () => ({ id, status: "completed" }));
  const control = vi.fn(async () => ({
    state: "continue",
    reason: "committed_derived_completion",
  }));
  const release = vi.fn(async () => ({ ...run, status: "failed_recoverable" }));
  const options = {
    actions: {
      getMaintenanceExecutionFence: vi.fn(async () => fence),
      resumeFinanceMaintenanceControl: control,
      settleFinanceMaintenanceCandidate: forbidden,
    },
    finances: {
      beginMaintenanceCandidatePreparation: forbidden,
      appendMaintenanceCandidatePage: forbidden,
      finalizeMaintenanceCandidatePreparation: forbidden,
      getMaintenanceCandidateQuestionContexts: forbidden,
      projectMaintenanceCandidateQuestionsForUser: forbidden,
      reconcileExactTransfersForUser: forbidden,
      syncDueAccountsForUser: forbidden,
      applyApprovedRules: forbidden,
      applyApprovedOneOffs: forbidden,
      refreshCashflowForUser: health,
      summarizeMaintenanceEffectsForRun: vi.fn(async () => ({
        categorizations: 0,
        transfers: 0,
        duplicateActions: 0,
      })),
    },
    maintenance: {
      claim: vi.fn(async () => ({ claimId: id, run })),
      createOrResume: vi.fn(async () => run),
      getHostBinding: vi.fn(async () => hostBinding),
      listStepRecords: vi.fn(async () => records),
      completeStep: vi.fn(async (input: { step: string; result: unknown }) => {
        records.push({
          step: input.step,
          status: "completed",
          result: input.result,
        });
      }),
      settle: vi.fn(async (input: { status: string; result: unknown }) => ({
        ...run,
        status: input.status,
        settledResult: input.result,
      })),
      releaseForRetry: release,
      renewClaim: vi.fn(async () => run),
      failStep: vi.fn(async () => undefined),
      getOwnedRun: vi.fn(async (_userId: string, runId: string) => ({ ...run, id: runId })),
      checkpointAndRelease: vi.fn(async (input: { checkpoint: unknown; status?: string }) => ({
        ...run,
        checkpoint: input.checkpoint,
        status: input.status ?? "queued",
      })),
    },
    challenge: { prepare: forbidden, resolve: forbidden },
    periodReviews: { createForRun: period },
    position: { readPosition: vi.fn(async () => position) },
    budget: { evaluateMaintenance: vi.fn(async () => budget) },
    now: () => new Date("2026-10-18T00:00:00Z"),
    status: {
      getFinanceStatus: vi.fn(async () => ({
        asOf: "2026-10-18T00:00:00Z",
        state: "maintained",
        freshness: { state: "current", blockers: [] },
        details: {
          rulebookVersion: revision,
          accounts: { items: [] },
          budget: { month: "2026-10" },
          health: { confidence: "reliable" },
          review: { total: 0 },
        },
      })),
    },
  };
  const service = createFinanceMaintenanceService(
    options as unknown as Parameters<typeof createFinanceMaintenanceService>[0],
  );
  return {
    id,
    run,
    fence,
    service,
    forbidden,
    health,
    period,
    control,
    release,
    options,
    records,
    checkpoint,
    budget,
    revision,
  };
}
it("finishes only derived checkpoints under the captured claim/fence, including a stale challenge checkpoint", async () => {
  const f = fixture();
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ status: "completed" });
  expect(f.forbidden).not.toHaveBeenCalled();
  expect(f.health).toHaveBeenCalledWith(
    f.id,
    { type: "all_outstanding" },
    expect.objectContaining({
      financeExecution: f.fence,
      maintenanceClaim: { runId: f.id, claimId: f.id },
      principal: expect.objectContaining({ actorId: f.fence.currentActorId, scopes: new Set() }),
    }),
    expect.any(Function),
  );
  expect(f.period).toHaveBeenCalledWith(f.id, f.id, expect.any(Object), {
    claimId: f.id,
    financeExecution: f.fence,
  });
  expect(f.options.maintenance.completeStep.mock.calls.map((call) => call[0].step)).toEqual([
    "health_refresh",
    "verify",
    "period_review",
  ]);
});
it("never replays economic work for an ambiguous receipt checkpoint", async () => {
  const f = fixture();
  f.control.mockResolvedValue({
    state: "reconciliation_required",
    reason: "economic_reconciliation_required",
  });
  await f.service.dispatchRun(f.id);
  expect(f.release).toHaveBeenCalledWith(
    expect.objectContaining({ claimId: f.id, code: "economic_reconciliation_required" }),
  );
  expect(f.forbidden).not.toHaveBeenCalled();
  expect(f.health).not.toHaveBeenCalled();
  expect(f.period).not.toHaveBeenCalled();
});
it("reports actual active human decisions instead of historical case totals", async () => {
  const f = fixture();
  const observed = await f.options.status.getFinanceStatus();
  f.options.status.getFinanceStatus.mockResolvedValue({
    ...observed,
    details: { ...observed.details, review: { total: 2000 } },
    attention: { complete: true, activeDecisionCount: 2 },
  } as typeof observed);
  const result = await f.service.dispatchRun(f.id);
  expect(result?.settledResult).toMatchObject({ questions: { total: 2 } });
});

function projection(records: Array<{ step: string; status: string; result: unknown }>) {
  const record = records.find((entry) => entry.step === "budget_and_health_projection");
  if (!record) throw new Error("Missing projection fixture");
  return record;
}

it.each([
  [
    "a malformed budget checkpoint",
    (f: ReturnType<typeof fixture>) => ({ position: f.checkpoint, budget: { state: "evaluated" } }),
    { code: "finance_budget_evaluation_missing" },
  ],
  [
    "an unavailable budget evaluation",
    (f: ReturnType<typeof fixture>) => ({
      position: f.checkpoint,
      budget: { ...f.budget, state: "unavailable", reasonCode: "dependency_unavailable" },
    }),
    { code: "finance_budget_evaluation_unavailable" },
  ],
  [
    "unavailable position facts",
    (f: ReturnType<typeof fixture>) => ({
      budget: f.budget,
      position: {
        ...f.checkpoint,
        facts: { ...f.checkpoint.facts, cash: { quality: "unavailable", reasons: [] } },
      },
    }),
    { code: "finance_position_evidence_unavailable" },
  ],
  [
    "an unsupported position scope",
    () => ({ position: { quality: "unavailable", reason: "unsupported_scope", scope: {} } }),
    { code: "finance_position_scope_unsupported" },
  ],
  [
    "an unexplained unavailable position",
    () => ({ position: { quality: "unavailable", reason: "provider_gap" } }),
    { code: "finance_position_evidence_missing" },
  ],
])("blocks a replay instead of completing over %s", async (_name, result, expected) => {
  const f = fixture();
  projection(f.records).result = result(f);
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
    status: "blocked",
    settledResult: expected,
  });
  expect(f.health).not.toHaveBeenCalled();
  expect(f.period).not.toHaveBeenCalled();
});

it("finishes with a question, not a failure, when only the amount left to spend is withheld", async () => {
  const f = fixture();
  const withheld = {
    quality: "unavailable",
    reasons: ["incomplete_evidence", "inferred_person_fact", "pending_transactions"],
  };
  projection(f.records).result = {
    budget: f.budget,
    position: { ...f.checkpoint, facts: { ...f.checkpoint.facts, spendable: withheld } },
  };
  const position = await f.options.position.readPosition();
  f.options.position.readPosition.mockResolvedValue({
    ...position,
    spendable: { ...withheld, cents: null, currency: "USD", sources: [] },
  } as never);
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
    status: "completed_with_questions",
    settledResult: {
      code: "needs_confirmation",
      confirmations: ["balance_payments"],
      recovery: "needs_confirmation",
    },
  });
  expect(f.period).toHaveBeenCalledOnce();
});

describe("an account the bank stopped sharing", () => {
  const dropped = (kind: string) => ({
    includeInPlanning: true,
    kind,
    synchronization: { failureCode: "plaid_account_missing_from_item" },
  });
  async function withDropped(kind: string, waitingOnAccounts: string[]) {
    const f = fixture();
    const unavailable = { quality: "unavailable", reasons: ["source_unavailable"] };
    const facts = { ...f.checkpoint.facts, investments: unavailable, netWorth: unavailable };
    projection(f.records).result = {
      budget: f.budget,
      position: { ...f.checkpoint, facts },
      waitingOnAccounts,
    };
    const observed = await f.options.status.getFinanceStatus();
    f.options.status.getFinanceStatus.mockResolvedValue({
      ...observed,
      details: { ...observed.details, accounts: { items: [dropped(kind)] } },
    } as unknown as typeof observed);
    const position = await f.options.position.readPosition();
    const fact = { ...unavailable, cents: null, currency: "USD", sources: [] };
    f.options.position.readPosition.mockResolvedValue({
      ...position,
      investments: fact,
      netWorth: fact,
    } as never);
    return f;
  }

  it("finishes upkeep without the totals that account feeds", async () => {
    const f = await withDropped("investment", ["investments", "netWorth"]);
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ status: "completed" });
    expect(f.period).toHaveBeenCalledOnce();
  });

  it.each([
    ["has no balance", { balance: null }],
    ["has no known owner", { ownershipShare: null, ownershipType: "unknown" }],
  ])("still blocks when another account %s", async (_case, gap) => {
    const f = await withDropped("investment", ["investments", "netWorth"]);
    const observed = await f.options.status.getFinanceStatus();
    const unvalued = {
      balance: 100,
      currencyCode: "USD",
      includeInPlanning: true,
      kind: "other",
      ownershipShare: 1,
      ownershipType: "individual",
      ...gap,
    };
    f.options.status.getFinanceStatus.mockResolvedValue({
      ...observed,
      details: { ...observed.details, accounts: { items: [dropped("investment"), unvalued] } },
    } as unknown as typeof observed);
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
      status: "blocked",
      settledResult: { code: "finance_position_evidence_unavailable" },
    });
  });

  it("still blocks on evidence that account does not explain", async () => {
    const f = await withDropped("debt", ["investments", "netWorth"]);
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
      status: "blocked",
      settledResult: { code: "finance_position_evidence_unavailable" },
    });
  });
});

it("records a recoverable step failure when derived completion has no saved position evidence", async () => {
  const f = fixture();
  f.records.splice(f.records.indexOf(projection(f.records)), 1);
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ id: f.id });
  expect(f.options.maintenance.failStep).toHaveBeenCalledWith(
    expect.objectContaining({
      code: "conflict",
      recoverable: true,
      safeMessage: "Canonical Finance position evidence is missing.",
      step: "verify",
    }),
  );
  expect(f.period).not.toHaveBeenCalled();
});

it("returns the owned run unchanged when the control checkpoint is already released", async () => {
  const f = fixture();
  f.control.mockResolvedValue({ state: "released", reason: undefined } as never);
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ id: f.id, status: "running" });
  expect(f.options.maintenance.getOwnedRun).toHaveBeenCalledWith(f.id, f.id);
  expect(f.health).not.toHaveBeenCalled();
});

it("uses the generic reconciliation code when the control result names no reason", async () => {
  const f = fixture();
  f.control.mockResolvedValue({ state: "reconciliation_required", reason: undefined } as never);
  await f.service.dispatchRun(f.id);
  expect(f.release).toHaveBeenCalledWith(
    expect.objectContaining({ code: "economic_reconciliation_required" }),
  );
});

it("fails verification recoverably while Finance sources are not current", async () => {
  const f = fixture();
  const observed = await f.options.status.getFinanceStatus();
  f.options.status.getFinanceStatus.mockResolvedValue({
    ...observed,
    freshness: { state: "stale", blockers: [] },
  } as unknown as typeof observed);
  await f.service.dispatchRun(f.id);
  expect(f.options.maintenance.failStep).toHaveBeenCalledWith(
    expect.objectContaining({
      code: "conflict",
      recoverable: true,
      safeMessage: "Finance source freshness must recover before verify.",
      step: "verify",
    }),
  );
  expect(f.options.maintenance.settle).not.toHaveBeenCalled();
});

it("starts over under the new rules when they change mid-run", async () => {
  const f = fixture();
  const observed = await f.options.status.getFinanceStatus();
  f.options.status.getFinanceStatus.mockResolvedValue({
    ...observed,
    details: { ...observed.details, rulebookVersion: `sha256:${"b".repeat(64)}` },
  } as typeof observed);
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
    status: "failed_terminal",
    settledResult: {
      code: "finance_rulebook_changed",
      message: "The Finance rulebook changed while maintenance was running.",
    },
  });
  expect(f.options.maintenance.createOrResume).toHaveBeenCalledExactlyOnceWith(
    expect.any(String),
    "finances",
    expect.anything(),
    `sha256:${"b".repeat(64)}`,
    hostBinding,
  );
  expect(f.health).not.toHaveBeenCalled();
});

it("returns the run even when the step failure cannot be recorded", async () => {
  const f = fixture();
  f.health.mockRejectedValue(new Error("database offline"));
  f.options.maintenance.failStep.mockRejectedValue(new Error("still offline"));
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ id: f.id });
  expect(f.options.maintenance.failStep).toHaveBeenCalledWith(
    expect.objectContaining({
      code: "finance_maintenance_failed",
      recoverable: true,
      safeMessage: "Finance maintenance could not finish this step.",
      step: "health_refresh",
    }),
  );
});

it.each([
  [{ created: 3, total: 3 }, 3],
  [{ total: 2 }, 0],
])("reports question creations from the recorded question step %j", async (questions, created) => {
  const f = fixture();
  f.records.push({ step: "questions", status: "completed", result: questions });
  f.options.finances.summarizeMaintenanceEffectsForRun.mockResolvedValue({
    categorizations: 0,
    transfers: 0,
    duplicateActions: 0,
    questions: 9,
  } as never);
  const result = await f.service.dispatchRun(f.id);
  expect(result?.settledResult).toMatchObject({ questions: { created } });
});

it("reports saved health and durable question effects when no step result recorded them", async () => {
  const f = fixture();
  f.records.splice(1, 1);
  f.records.push({
    step: "health_refresh",
    status: "completed",
    result: { applicability: "applied" },
  });
  f.options.finances.summarizeMaintenanceEffectsForRun.mockResolvedValue({
    categorizations: 2,
    transfers: 1,
    duplicateActions: 0,
    questions: 4,
  } as never);
  const result = await f.service.dispatchRun(f.id);
  expect(f.health).not.toHaveBeenCalled();
  expect(result?.settledResult).toMatchObject({
    applied: { categorizations: 2, transfers: 1 },
    health: { applicability: "applied", confidence: "reliable", refreshed: false },
    questions: { created: 4, total: 0 },
  });
});

describe("replayed question projection after commit", () => {
  function questionReplay() {
    const f = fixture();
    // An ordinary resumed claim, not a control-only derived completion.
    f.control.mockResolvedValue({ state: "continue", reason: undefined } as never);
    const project = vi.fn(async () => ({ created: 0, total: 1, rebuild: false }));
    f.options.finances.projectMaintenanceCandidateQuestionsForUser = project as never;
    f.run.checkpoint = { phase: "health_refresh" } as never;
    return { f, project };
  }

  it("fails closed when the challenged candidate revision is missing", async () => {
    const { f, project } = questionReplay();
    f.records[1] = {
      step: "challenge_resolve",
      status: "completed",
      result: { candidateId: f.id, questions: 2 },
    };
    await f.service.dispatchRun(f.id);
    expect(project).not.toHaveBeenCalled();
    expect(f.options.maintenance.failStep).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "conflict",
        safeMessage: "The challenged Finance candidate is unavailable.",
      }),
    );
  });

  it("hands off to the successor run when replayed questions require a rebuild", async () => {
    const { f, project } = questionReplay();
    const successorRunId = "22222222-2222-4222-8222-222222222222";
    project.mockResolvedValue({ created: 0, total: 0, rebuild: true, successorRunId } as never);
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ id: successorRunId });
    expect(project).toHaveBeenCalledWith(
      expect.objectContaining({ candidateId: f.id, candidateRevision: f.revision, runId: f.id }),
    );
    expect(f.health).not.toHaveBeenCalled();
  });

  it("projects questions and completes with outstanding questions", async () => {
    const { f, project } = questionReplay();
    const observed = await f.options.status.getFinanceStatus();
    f.options.status.getFinanceStatus.mockResolvedValue({
      ...observed,
      details: { ...observed.details, review: { total: 1 } },
    } as typeof observed);
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
      status: "completed_with_questions",
    });
    expect(project).toHaveBeenCalledOnce();
    expect(f.health).toHaveBeenCalledOnce();
  });
});

describe("startOrResume", () => {
  function resumable(settledResult: unknown, state = "maintained") {
    const f = fixture();
    const blocked = { ...f.run, status: "blocked", settledResult };
    const maintenance = Object.assign(f.options.maintenance, {
      createOrResume: vi.fn(async () => blocked),
      restartBlocked: vi.fn(async () => ({ ...blocked, status: "queued", restarted: true })),
      requeue: vi.fn(async () => ({ ...blocked, status: "queued", requeued: true })),
    });
    const observed = f.options.status.getFinanceStatus;
    f.options.status.getFinanceStatus = vi.fn(async () => ({
      ...(await observed()),
      state,
    })) as never;
    return { f, blocked, maintenance };
  }

  it.each([
    "finance_position_evidence_unavailable",
    "finance_position_evidence_missing",
    "finance_position_evidence_changed",
    "finance_budget_evaluation_unavailable",
    "finance_budget_evaluation_missing",
    "finance_budget_evaluation_changed",
    "finance_canonical_evidence_changed",
  ])("restarts a run blocked by %s once Finance is healthy", async (code) => {
    const { f, maintenance } = resumable({ code });
    await expect(f.service.startOrResume(f.id, { type: "all_outstanding" })).resolves.toMatchObject(
      { restarted: true },
    );
    expect(maintenance.restartBlocked).toHaveBeenCalledWith({
      expectedRulebookVersion: f.revision,
      runId: f.id,
    });
    expect(maintenance.requeue).not.toHaveBeenCalled();
  });

  it("keeps a run blocked by an unsupported scope as-is", async () => {
    const { f, blocked, maintenance } = resumable({ code: "finance_position_scope_unsupported" });
    await expect(f.service.startOrResume(f.id, { type: "all_outstanding" })).resolves.toBe(blocked);
    expect(maintenance.restartBlocked).not.toHaveBeenCalled();
    expect(maintenance.requeue).not.toHaveBeenCalled();
  });

  it("requeues any other blocked run once Finance is healthy", async () => {
    const { f, maintenance } = resumable(null);
    await expect(f.service.startOrResume(f.id, { type: "all_outstanding" })).resolves.toMatchObject(
      { requeued: true },
    );
    expect(maintenance.requeue).toHaveBeenCalledWith({
      expectedRulebookVersion: f.revision,
      expectedStatus: "blocked",
      runId: f.id,
    });
  });

  it("leaves a blocked run alone while Finance itself is still blocked", async () => {
    const { f, blocked, maintenance } = resumable(
      { code: "finance_position_evidence_missing" },
      "blocked",
    );
    await expect(f.service.startOrResume(f.id, { type: "all_outstanding" })).resolves.toBe(blocked);
    expect(maintenance.restartBlocked).not.toHaveBeenCalled();
    expect(maintenance.requeue).not.toHaveBeenCalled();
  });
});

describe("dispatchDue and getRun", () => {
  it("bounds the batch and counts only claimed runs", async () => {
    const f = fixture();
    const other = "33333333-3333-4333-8333-333333333333";
    const listDueRunIds = vi.fn(async () => [f.id, other]);
    Object.assign(f.options.maintenance, { listDueRunIds });
    f.options.maintenance.claim.mockImplementation((async (runId: string) =>
      runId === f.id ? { claimId: f.id, run: f.run } : null) as never);
    const result = await f.service.dispatchDue(50);
    expect(listDueRunIds).toHaveBeenCalledWith("finances", 5);
    expect(result).toMatchObject({ attempted: 2, claimed: 1, runs: [{ status: "completed" }] });
    await f.service.dispatchDue(0);
    expect(listDueRunIds).toHaveBeenLastCalledWith("finances", 1);
  });

  it("hides maintenance runs that belong to another workspace", async () => {
    const f = fixture();
    await expect(f.service.getRun(f.id, f.id)).resolves.toMatchObject({ domain: "finances" });
    f.options.maintenance.getOwnedRun.mockResolvedValueOnce({ ...f.run, domain: "mail" });
    await expect(f.service.getRun(f.id, f.id)).rejects.toMatchObject({
      code: "not_found",
      message: "Finance maintenance run not found.",
    });
  });
});

describe("candidate step loop", () => {
  const completedSteps = (...steps: string[]) =>
    steps.map((step) => ({ step, status: "completed", result: {} as unknown }));

  function loop(options: { reason?: string; steps: string[] }) {
    const f = fixture();
    f.control.mockResolvedValue({ state: "continue", reason: options.reason } as never);
    f.run.checkpoint = { phase: "loop" } as never;
    f.records.splice(0, f.records.length, ...completedSteps(...options.steps));
    for (const record of f.records)
      if (record.step === "budget_and_health_projection")
        record.result = { position: f.checkpoint, budget: f.budget };
    return f;
  }
  const throughProjection = [
    "preflight",
    "synchronize",
    "reconcile",
    "prepare",
    "questions",
    "budget_and_health_projection",
    "challenge_prepare",
  ];

  it("releases a control-only resume before any earlier maintenance step runs again", async () => {
    const f = loop({ reason: "control_only_challenge_resolve", steps: ["preflight"] });
    await f.service.dispatchRun(f.id);
    expect(f.options.maintenance.releaseForRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "finance_authorization_control_pending",
        safeMessage: "Resume the saved candidate authorization before additional maintenance work.",
      }),
    );
    expect(f.options.maintenance.completeStep).not.toHaveBeenCalled();
  });

  it("returns a prepared candidate to its challenge when the checkpoint is waiting there", async () => {
    const f = loop({ steps: ["preflight", "synchronize", "reconcile"] });
    f.records.push({
      step: "prepare",
      status: "completed",
      result: { candidateId: f.id, revision: f.revision },
    });
    f.run.checkpoint = { phase: "challenge" } as never;
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
      checkpoint: { candidateId: f.id, phase: "challenge", revision: f.revision },
      status: "awaiting_agent_challenge",
    });
    expect(f.options.maintenance.completeStep).not.toHaveBeenCalled();
  });

  it("fails the challenge preparation step when the prepared candidate was not recorded", async () => {
    const f = loop({ steps: throughProjection.slice(0, -1) });
    const prepare = f.records.find((record) => record.step === "prepare");
    if (prepare) prepare.result = undefined;
    await f.service.dispatchRun(f.id);
    expect(f.options.maintenance.failStep).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "conflict",
        safeMessage: "Finance candidate preparation is missing.",
        step: "challenge_prepare",
      }),
    );
  });

  it("settles blocked when Finance itself is blocked right after synchronization", async () => {
    const f = loop({ steps: ["preflight"] });
    const sync = vi.fn(async () => ({ failed: 0, skipped: 0 }));
    Object.assign(f.options.finances, { syncDueAccountsForUser: sync });
    const observed = await f.options.status.getFinanceStatus();
    f.options.status.getFinanceStatus.mockResolvedValue({
      ...observed,
      state: "blocked",
    } as typeof observed);
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ status: "blocked" });
    expect(sync).toHaveBeenCalledOnce();
    expect(f.options.maintenance.completeStep).not.toHaveBeenCalled();
  });

  it("restarts preparation when a newer discovery supersedes the candidate page", async () => {
    const f = loop({ steps: ["preflight", "synchronize", "reconcile"] });
    Object.assign(f.options.finances, {
      beginMaintenanceCandidatePreparation: vi.fn(async () => ({ complete: false, cursor: null })),
      proposeOutstandingCategorizations: vi.fn(async () => ({ items: [], nextCursor: null })),
      getMaintenanceCandidateQuestionContexts: vi.fn(async () => new Map()),
      appendMaintenanceCandidatePage: vi.fn(async () => ({ status: "superseded" })),
    });
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
      checkpoint: { phase: "prepare", restarted: true },
    });
    expect(f.options.maintenance.completeStep).not.toHaveBeenCalled();
  });

  it("counts no questions when the prepared candidate recorded none, then releases at the challenge", async () => {
    const f = loop({ steps: ["preflight", "synchronize", "reconcile", "prepare"] });
    const prepareChallenge = vi.fn(async () => ({ id: f.id }));
    f.options.challenge.prepare = prepareChallenge as never;
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
      status: "awaiting_agent_challenge",
      checkpoint: { phase: "challenge" },
    });
    const steps = f.options.maintenance.completeStep.mock.calls.map((call) => call[0]);
    expect(steps.map((step) => step.step)).toEqual([
      "questions",
      "budget_and_health_projection",
      "challenge_prepare",
    ]);
    expect(steps[0]?.result).toEqual({ created: 0, total: 0 });
    expect(prepareChallenge).toHaveBeenCalledWith(f.id, f.id, undefined);
  });

  it("resumes a saved control-only challenge resolution without settling economic work", async () => {
    const f = loop({ reason: "control_only_challenge_resolve", steps: throughProjection });
    f.records.push({
      step: "challenge_resolve",
      status: "completed",
      result: { candidateId: f.id, candidateRevision: f.revision, questions: 0 },
    });
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ id: f.id });
    expect(f.options.maintenance.checkpointAndRelease).toHaveBeenCalledWith(
      expect.objectContaining({
        checkpoint: { candidateId: f.id, phase: "challenge", revision: f.revision },
        status: "awaiting_agent_challenge",
      }),
    );
    expect(f.options.maintenance.completeStep).not.toHaveBeenCalled();
    expect(f.forbidden).not.toHaveBeenCalled();
  });

  it("settles a resolved challenge under the captured execution fence and actor", async () => {
    const f = loop({ steps: throughProjection });
    const resolve = vi.fn(async () => ({
      candidateId: f.id,
      candidateRevision: f.revision,
      questions: 0,
      submittingAgentId: "submitting-agent",
    }));
    const settle = vi.fn(async () => undefined);
    f.options.challenge.resolve = resolve as never;
    f.options.actions.settleFinanceMaintenanceCandidate = settle as never;
    await f.service.dispatchRun(f.id);
    expect(resolve).toHaveBeenCalledWith(f.id, f.id, {
      claimId: f.id,
      financeExecution: f.fence,
    });
    expect(settle).toHaveBeenCalledWith(
      f.id,
      f.revision,
      expect.objectContaining({
        financeExecution: f.fence,
        principal: expect.objectContaining({ actorId: f.fence.currentActorId, actorType: "agent" }),
      }),
    );
  });

  it("projects resolved questions under the fence and hands a rebuild to its successor", async () => {
    const f = loop({ steps: throughProjection });
    const successorRunId = "44444444-4444-4444-8444-444444444444";
    f.options.challenge.resolve = vi.fn(async () => ({
      candidateId: f.id,
      candidateRevision: f.revision,
      questions: 2,
    })) as never;
    const project = vi.fn(async () => ({ created: 0, total: 0, rebuild: true, successorRunId }));
    f.options.finances.projectMaintenanceCandidateQuestionsForUser = project as never;
    await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({ id: successorRunId });
    expect(project).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ financeExecution: f.fence }),
      }),
    );
    expect(f.options.maintenance.completeStep).not.toHaveBeenCalled();
  });

  it("fails the challenge resolution step when the candidate revision is unavailable", async () => {
    const f = loop({ steps: throughProjection });
    f.options.challenge.resolve = vi.fn(async () => ({ candidateId: f.id, questions: 0 })) as never;
    await f.service.dispatchRun(f.id);
    expect(f.options.maintenance.failStep).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "conflict",
        safeMessage: "The challenged Finance candidate is unavailable.",
        step: "challenge_resolve",
      }),
    );
  });
});

it("blocks verification when the current budget evaluation becomes unavailable", async () => {
  const f = fixture();
  const unavailable = { ...f.budget, state: "unavailable", reasonCode: "dependency_unavailable" };
  f.options.budget.evaluateMaintenance.mockResolvedValue(unavailable as never);
  await expect(f.service.dispatchRun(f.id)).resolves.toMatchObject({
    status: "blocked",
    settledResult: { code: "finance_budget_evaluation_unavailable", budget: unavailable },
  });
  expect(f.period).not.toHaveBeenCalled();
});
