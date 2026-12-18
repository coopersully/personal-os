import { randomUUID } from "node:crypto";
import {
  auditEvents,
  financeAccounts,
  financeAnswerContinuations,
  financeMaintenanceCandidates,
  financeReviewActionRequests,
  financeReviewAnswers,
  financeReviewCases,
  financeTransactions,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import type { FinanceHumanWorkRef } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import type { FinanceMutationContext, FinanceTransaction } from "./context.js";
import {
  finishMaintenanceReviewFromApp,
  issueMaintenanceReviewQuestion,
  recordMaintenanceReviewAppAnswer,
  resolveMaintenanceReviewQuestion,
} from "./review-action-service.js";

// These unit fixtures fake one Finance message table; route the channel store through it.
vi.mock("./chat-messages.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./chat-messages.js")>();
  const { financeChatMessages: messages } = await import("@personal-os/database");
  return {
    ...actual,
    insertFinanceChatMessages: async (
      tx: {
        insert: (table: unknown) => {
          values: (value: unknown) => { returning: () => Promise<unknown[]> };
        };
      },
      values: unknown[],
    ) => {
      const rows = [];
      for (const value of values)
        rows.push(...(await tx.insert(messages).values(value).returning()));
      return rows;
    },
  };
});

const owner = randomUUID(),
  caseId = randomUUID(),
  transactionId = randomUUID(),
  accountId = randomUUID(),
  runId = randomUUID(),
  candidateId = randomUUID(),
  scheduleId = randomUUID();
const maxRevision = 9223372036854775807n;

type Review = typeof financeReviewCases.$inferSelect;
function reviewRow(patch: Partial<Review> = {}): Review {
  return {
    id: caseId,
    userId: owner,
    transactionId,
    status: "open",
    reasonCode: "category_ambiguity",
    evidence: {
      prompt: "What was this purchase for?",
      maintenanceRunId: runId,
      candidateId,
      candidateRevision: "candidate-1",
    },
    resolution: null,
    humanAction: { state: "absent" },
    contextualRevision: 3n,
    actionRevision: 0n,
    ...patch,
  } as Review;
}

/** Table-aware storage seam; every authority decision in the service stays real. */
function fixture() {
  const rows = new Map<unknown, unknown[]>([
    [financeReviewCases, [reviewRow()]],
    [financeTransactions, [{ id: transactionId, accountId, pending: false, needsReview: true }]],
    [financeAccounts, [{ id: accountId, status: "manual" }]],
    [workspaceMaintenanceRuns, [{ id: runId, automationScheduleId: scheduleId }]],
    [financeMaintenanceCandidates, [{ id: candidateId }]],
    [financeReviewActionRequests, [{ prompt: "What was this purchase for?" }]],
  ]);
  const queues = new Map<unknown, unknown[][]>();
  const inserted = new Map<unknown, unknown[]>();
  const updated = new Map<unknown, Record<string, unknown>[]>();
  const omitUpdate = new Set<unknown>();
  const select = () => ({
    from: (table: unknown) => {
      const result = queues.get(table)?.shift() ?? rows.get(table) ?? [];
      const chain = Object.assign(Promise.resolve(result), {
        where: () => chain,
        for: () => chain,
        limit: () => chain,
        innerJoin: () => chain,
      });
      return chain;
    },
  });
  const tx = {
    select,
    insert: (table: unknown) => ({
      values: (value: Record<string, unknown>) => {
        inserted.set(table, [...(inserted.get(table) ?? []), value]);
        const chain = Object.assign(Promise.resolve(), {
          onConflictDoUpdate: () => chain,
          returning: async () => [{ id: randomUUID(), nextSequence: 1n, ...value }],
        });
        return chain;
      },
    }),
    update: (table: unknown) => ({
      set: (value: Record<string, unknown>) => {
        updated.set(table, [...(updated.get(table) ?? []), value]);
        const chain = Object.assign(Promise.resolve(), {
          where: () => chain,
          returning: async () => (omitUpdate.has(table) ? [] : [{ id: caseId, ...value }]),
        });
        return chain;
      },
    }),
  } as unknown as FinanceTransaction;
  return { tx, rows, queues, inserted, updated, omitUpdate };
}

/** Issues a real request through the service and returns the stored open review row. */
async function issued() {
  const f = fixture();
  const result = await issueMaintenanceReviewQuestion(f.tx, owner, caseId);
  const humanAction = f.updated.get(financeReviewCases)?.[0]?.humanAction as Review["humanAction"];
  if (!result || humanAction.state !== "open") throw new Error("issuance");
  const open = reviewRow({ humanAction, actionRevision: 1n });
  const work: FinanceHumanWorkRef = {
    domain: "finances",
    kind: "question",
    id: caseId,
    revision: humanAction.request.work.revision,
    actionRevision: "1",
  };
  return { request: humanAction.request, open, work };
}

const retry = { code: "conflict", details: { retryable: true } };

describe("maintenance review question issuance", () => {
  it("issues one canonical request bound to the current case revision", async () => {
    const f = fixture();
    const result = await issueMaintenanceReviewQuestion(f.tx, owner, caseId);
    expect(result?.review.id).toBe(caseId);
    expect(f.inserted.get(financeReviewActionRequests)?.[0]).toMatchObject({
      reviewCaseId: caseId,
      actionRevision: 1n,
      prompt: "What was this purchase for?",
    });
    expect(f.updated.get(financeReviewCases)?.[0]?.humanAction).toMatchObject({
      state: "open",
      request: { work: { id: caseId, revision: "4", actionRevision: "1" } },
    });
  });
  it.each([
    ["an app clarification", { resolution: { type: "clarify", answer: "Gift" } }],
    ["a stored clarification", { evidence: { ...reviewRow().evidence, clarification: "Gift" } }],
    ["a resolved case", { status: "resolved" }],
  ] as const)("does not ask again after %s", async (_label, patch) => {
    const f = fixture();
    f.rows.set(financeReviewCases, [reviewRow(patch as Partial<Review>)]);
    expect(await issueMaintenanceReviewQuestion(f.tx, owner, caseId)).toBeUndefined();
    expect(f.inserted.size).toBe(0);
    expect(f.updated.size).toBe(0);
  });
  it("does not ask when the originating maintenance candidate is no longer challenged", async () => {
    const f = fixture();
    f.rows.set(financeMaintenanceCandidates, []);
    expect(await issueMaintenanceReviewQuestion(f.tx, owner, caseId)).toBeUndefined();
    f.rows.set(financeMaintenanceCandidates, [{ id: candidateId }]);
    f.rows.set(workspaceMaintenanceRuns, []);
    expect(await issueMaintenanceReviewQuestion(f.tx, owner, caseId)).toBeUndefined();
    expect(f.inserted.size).toBe(0);
  });
  it("asks for a retry at the revision ceiling or when the case changed concurrently", async () => {
    const f = fixture();
    f.rows.set(financeReviewCases, [reviewRow({ contextualRevision: maxRevision })]);
    await expect(issueMaintenanceReviewQuestion(f.tx, owner, caseId)).rejects.toMatchObject(retry);
    expect(f.inserted.size).toBe(0);
    const g = fixture();
    g.omitUpdate.add(financeReviewCases);
    await expect(issueMaintenanceReviewQuestion(g.tx, owner, caseId)).rejects.toMatchObject(retry);
  });
  it("preserves an already open request for the same basis", async () => {
    const { open } = await issued();
    const f = fixture();
    f.rows.set(financeReviewCases, [open]);
    expect(await issueMaintenanceReviewQuestion(f.tx, owner, caseId)).toBeUndefined();
    expect(f.inserted.size).toBe(0);
  });
  it("withdraws the open request when its reason changes and issues a replacement", async () => {
    const { open, request } = await issued();
    const f = fixture();
    f.rows.set(financeReviewCases, [
      { ...open, reasonCode: "merchant_identity", contextualRevision: 4n },
    ]);
    const result = await issueMaintenanceReviewQuestion(f.tx, owner, caseId);
    expect(result?.request.reviewCaseId).toBe(caseId);
    expect(f.updated.get(financeReviewActionRequests)?.[0]).toMatchObject({ state: "withdrawn" });
    expect(f.inserted.get(financeReviewActionRequests)?.[0]).toMatchObject({ actionRevision: 2n });
    expect(f.inserted.get(financeReviewActionRequests)?.[0]).not.toMatchObject({
      id: request.requestId,
    });
  });
});

describe("maintenance review question resolution", () => {
  it("resolves the current question with a minimal prompt and case destination", async () => {
    const { open, work } = await issued();
    const f = fixture();
    f.rows.set(financeReviewCases, [open]);
    expect(await resolveMaintenanceReviewQuestion(owner, work, f.tx)).toMatchObject({
      state: "current",
      prompt: "What was this purchase for?",
      value: { work, destination: `/finances/review?case=${caseId}`, disclosure: "minimal" },
    });
  });
  it("reports non-question work and cases without an action as unavailable", async () => {
    const { work } = await issued();
    const f = fixture();
    expect(
      await resolveMaintenanceReviewQuestion(owner, { ...work, kind: "review" } as never, f.tx),
    ).toEqual({ state: "unavailable" });
    expect(await resolveMaintenanceReviewQuestion(owner, work, f.tx)).toEqual({
      state: "unavailable",
    });
    f.rows.set(financeReviewCases, []);
    expect(await resolveMaintenanceReviewQuestion(owner, work, f.tx)).toEqual({
      state: "unavailable",
    });
  });
  it("asks for a retry when the transaction, account or case identity moved under the lock", async () => {
    const { open, work } = await issued();
    for (const variant of ["preview", "account", "transaction", "moved"] as const) {
      const f = fixture();
      f.rows.set(financeReviewCases, [open]);
      if (variant === "preview") f.rows.set(financeTransactions, []);
      if (variant === "account") f.rows.set(financeAccounts, []);
      if (variant === "transaction")
        f.queues.set(financeTransactions, [[{ id: transactionId, accountId }], []]);
      if (variant === "moved")
        f.queues.set(financeTransactions, [
          [{ id: transactionId, accountId }],
          [{ id: transactionId, accountId: randomUUID() }],
        ]);
      await expect(resolveMaintenanceReviewQuestion(owner, work, f.tx)).rejects.toMatchObject(
        retry,
      );
    }
  });
  it.each(["issuance", "lineage", "pending", "account", "revision"] as const)(
    "marks the question stale when %s no longer qualifies",
    async (variant) => {
      const { open, work } = await issued();
      const f = fixture();
      f.rows.set(financeReviewCases, [open]);
      if (variant === "issuance") f.rows.set(financeReviewActionRequests, []);
      if (variant === "lineage")
        f.rows.set(financeReviewCases, [{ ...open, evidence: { prompt: "No lineage" } }]);
      if (variant === "pending")
        f.rows.set(financeTransactions, [
          { id: transactionId, accountId, pending: true, needsReview: true },
        ]);
      if (variant === "account") f.rows.set(financeAccounts, [{ id: accountId, status: "error" }]);
      const target = variant === "revision" ? { ...work, revision: "99" } : work;
      expect(await resolveMaintenanceReviewQuestion(owner, target, f.tx)).toEqual({
        state: "stale",
      });
    },
  );
  it("keeps answered requests resolved", async () => {
    const { open, request, work } = await issued();
    const f = fixture();
    f.rows.set(financeReviewCases, [{ ...open, status: "resolved" }]);
    expect(await resolveMaintenanceReviewQuestion(owner, work, f.tx)).toEqual({
      state: "resolved",
    });
    f.rows.set(financeReviewCases, [
      {
        ...open,
        humanAction: {
          state: "consumed",
          request,
          terminal: { requestId: request.requestId, operationId: randomUUID() },
        },
      },
    ]);
    expect(await resolveMaintenanceReviewQuestion(owner, work, f.tx)).toEqual({
      state: "resolved",
    });
  });
});

describe("maintenance review completion from the app", () => {
  it("returns null when no request is open", async () => {
    const f = fixture();
    expect(await finishMaintenanceReviewFromApp(f.tx, reviewRow(), "consume")).toBeNull();
    expect(f.updated.size).toBe(0);
  });
  it.each(["consume", "withdraw"] as const)(
    "records the %s terminal state once",
    async (transition) => {
      const { open, request } = await issued();
      const f = fixture();
      f.rows.set(financeReviewCases, [open]);
      const result = await finishMaintenanceReviewFromApp(f.tx, open, transition);
      expect(result).toMatchObject({
        state: transition === "consume" ? "consumed" : "withdrawn",
        request: { requestId: request.requestId },
      });
      expect(f.updated.get(financeReviewActionRequests)?.[0]).toMatchObject({
        state: transition === "consume" ? "consumed" : "withdrawn",
      });
    },
  );
  it.each(["missing", "revision", "request", "lineage", "write"] as const)(
    "asks for a retry when the locked case differs: %s",
    async (variant) => {
      const { open } = await issued();
      const f = fixture();
      f.rows.set(financeReviewCases, [open]);
      if (variant === "missing") f.queues.set(financeReviewCases, [[open], []]);
      if (variant === "revision")
        f.queues.set(financeReviewCases, [[open], [{ ...open, contextualRevision: 9n }]]);
      if (variant === "request") {
        const other = await issued();
        f.queues.set(financeReviewCases, [[open], [other.open]]);
      }
      if (variant === "lineage") f.rows.set(financeMaintenanceCandidates, []);
      if (variant === "write") f.omitUpdate.add(financeReviewActionRequests);
      await expect(finishMaintenanceReviewFromApp(f.tx, open, "consume")).rejects.toMatchObject(
        retry,
      );
    },
  );
});

describe("maintenance review app answer recording", () => {
  const context: FinanceMutationContext = {
    userId: owner,
    actorId: owner,
    actorType: "user",
    canMutate: true,
    canSelfApprove: false,
    bypassEnabled: false,
    requestId: "request",
  };
  const recordedAt = new Date("2026-10-18T12:00:00Z");
  it("records nothing for a withdrawn request", async () => {
    const { open, request } = await issued();
    const f = fixture();
    await recordMaintenanceReviewAppAnswer(
      f.tx,
      open,
      4n,
      {
        state: "withdrawn",
        request,
        terminal: { requestId: request.requestId, operationId: randomUUID() },
      },
      "Gift",
      context,
      recordedAt,
    );
    expect(f.inserted.size).toBe(0);
  });
  it("records a consumed app answer with its run continuation and audit", async () => {
    const { open, request } = await issued();
    const operationId = randomUUID();
    const f = fixture();
    await recordMaintenanceReviewAppAnswer(
      f.tx,
      open,
      4n,
      { state: "consumed", request, terminal: { requestId: request.requestId, operationId } },
      "Gift",
      context,
      recordedAt,
    );
    expect(f.inserted.get(financeReviewAnswers)?.[0]).toMatchObject({
      sourceKind: "app",
      text: "Gift",
      operationId,
      resultingWorkRevision: 4n,
    });
    expect(f.inserted.get(financeAnswerContinuations)?.[0]).toMatchObject({
      automationScheduleId: scheduleId,
    });
    expect(f.inserted.get(auditEvents)?.[0]).toMatchObject({
      action: "finance.review_answer.accepted",
      entityId: caseId,
    });
  });
  it("attributes an agent answer and has no schedule without maintenance lineage", async () => {
    const { open, request } = await issued();
    const operationId = randomUUID();
    const f = fixture();
    await recordMaintenanceReviewAppAnswer(
      f.tx,
      { ...open, evidence: { prompt: "No lineage" } },
      4n,
      { state: "consumed", request, terminal: { requestId: request.requestId, operationId } },
      "Gift",
      { ...context, actorType: "agent", actorId: randomUUID() },
      recordedAt,
    );
    expect(f.inserted.get(financeReviewAnswers)?.[0]).toMatchObject({
      sourceKind: "agent",
      actorType: "agent",
    });
    expect(f.inserted.get(financeAnswerContinuations)?.[0]).toMatchObject({
      automationScheduleId: null,
    });
  });
});
