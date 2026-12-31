import { randomUUID } from "node:crypto";
import {
  auditEvents,
  type Database,
  workspaceMaintenanceRuns,
  workspaceMaintenanceSteps,
} from "@personal-os/database";
import {
  type AssistantDomain,
  type MaintenanceRun,
  type MaintenanceScope,
  type MaintenanceSettlementStatus,
  maintenanceRunSchema,
  maintenanceScopeSchema,
} from "@personal-os/domain";
import { and, asc, eq, gt, inArray, or, type SQL, sql } from "drizzle-orm";
import { type AuditMutation, auditValues } from "../audit.js";
import { AppError, isUniqueViolation } from "../errors.js";

export const openMaintenanceStatuses = [
  "queued",
  "running",
  "awaiting_agent_challenge",
  "awaiting_approval",
  "blocked",
  "failed_recoverable",
] as const;
const leaseMilliseconds = 2 * 60_000;
const recoverableRetryMilliseconds = 60_000;

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type MaintenanceHostBinding = {
  automationScheduleId: string;
  authorizationConnectionId: string;
};
type Options = { db: Database | Tx; now: () => Date };

type CompleteStepInput = {
  claimId: string;
  idempotencyKey: string;
  result: unknown;
  runId: string;
  step: string;
};

type FailStepInput = {
  claimId: string;
  code: string;
  recoverable: boolean;
  runId: string;
  safeMessage: string;
  step: string;
};

type SettleInput = {
  claimId: string;
  result: unknown;
  runId: string;
  status: MaintenanceSettlementStatus;
};

type RequeueInput = {
  expectedRulebookVersion: string;
  expectedStatus: "awaiting_approval" | "blocked";
  runId: string;
};

/** Why a blocked run was closed in favor of a fresh successor. */
export type BlockedRunSupersession = "superseded_by_manual_retry" | "superseded_blockers_cleared";

type RestartBlockedInput = {
  /** Recorded in the same transaction, against the superseded run. */
  audit?: Pick<AuditMutation, "action" | "principal" | "requestId">;
  expectedRulebookVersion: string;
  recovery?: BlockedRunSupersession;
  runId: string;
  /** The successor's rulebook; defaults to the superseded run's. */
  successorRulebookVersion?: string;
};

type ListBlockedInput = {
  /** Continue after this run ID, so runs that stay blocked cannot starve later ones. */
  afterId?: string | null;
  /** Skip runs changed within this window so a run that re-blocks is not retried every tick. */
  idleMilliseconds: number;
  limit: number;
};

type CheckpointAndReleaseInput = {
  checkpoint: unknown;
  claimId: string;
  runId: string;
  status?: "awaiting_agent_challenge" | "awaiting_approval" | "queued";
};

type RenewClaimInput = {
  claimId: string;
  runId: string;
};

type ReviseCompletedStepInput = CompleteStepInput;

type ReleaseForRetryInput = {
  claimId: string;
  code: string;
  runId: string;
  safeMessage: string;
};

export type WorkspaceMaintenanceStepRecord = {
  idempotencyKey: string;
  result: unknown;
  status: "completed" | "failed_recoverable" | "failed_terminal";
  step: string;
};

export type WorkspaceMaintenanceService = {
  createOrResume: (
    userId: string,
    domain: AssistantDomain,
    scope: MaintenanceScope,
    rulebookVersion: string,
    host?: MaintenanceHostBinding,
  ) => Promise<MaintenanceRun>;
  claim: (
    runId: string,
    domain?: AssistantDomain,
  ) => Promise<{ claimId: string; run: MaintenanceRun } | null>;
  checkpointAndRelease: (input: CheckpointAndReleaseInput) => Promise<MaintenanceRun>;
  completeStep: (input: CompleteStepInput) => Promise<void>;
  failStep: (input: FailStepInput) => Promise<void>;
  getHostBinding: (runId: string) => Promise<MaintenanceHostBinding | undefined>;
  getOwnedRun: (userId: string, runId: string) => Promise<MaintenanceRun>;
  listBlockedRuns: (domain: AssistantDomain, input: ListBlockedInput) => Promise<MaintenanceRun[]>;
  listDueRunIds: (domain: AssistantDomain, limit: number) => Promise<string[]>;
  listStepRecords: (runId: string) => Promise<WorkspaceMaintenanceStepRecord[]>;
  releaseForRetry: (input: ReleaseForRetryInput) => Promise<MaintenanceRun>;
  renewClaim: (input: RenewClaimInput) => Promise<MaintenanceRun>;
  reviseCompletedStep: (input: ReviseCompletedStepInput) => Promise<void>;
  requeue: (input: RequeueInput) => Promise<MaintenanceRun>;
  restartBlocked: (input: RestartBlockedInput) => Promise<MaintenanceRun>;
  settle: (input: SettleInput) => Promise<MaintenanceRun>;
};

type RunRow = typeof workspaceMaintenanceRuns.$inferSelect;
type FencedRunUpdate = Omit<
  Partial<typeof workspaceMaintenanceRuns.$inferInsert>,
  "retryAt" | "updatedAt"
> & {
  retryAt?: Date | null | SQL;
};

function serializeRun(row: RunRow): MaintenanceRun {
  return maintenanceRunSchema.parse({
    id: row.id,
    userId: row.userId,
    domain: row.domain,
    scope: row.scope,
    status: row.status,
    rulebookVersion: row.rulebookVersion,
    sourceSnapshot: row.sourceSnapshot ?? null,
    checkpoint: row.checkpoint ?? null,
    leaseExpiresAt: row.leaseExpiresAt?.toISOString() ?? null,
    retryAt: row.retryAt?.toISOString() ?? null,
    lastSafeError: row.lastSafeError ?? null,
    settledResult: row.settledResult ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

function stableJson(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, nestedValue: unknown) => {
    if (nestedValue !== null && typeof nestedValue === "object" && !Array.isArray(nestedValue)) {
      const record = nestedValue as Record<string, unknown>;
      return Object.fromEntries(
        Object.keys(record)
          .sort()
          .map((key) => [key, record[key]]),
      );
    }
    return nestedValue;
  });
}

function jsonMatches(left: unknown, right: unknown): boolean {
  return stableJson(left) === stableJson(right);
}

function incompatibleRun(current: RunRow): AppError {
  return new AppError("conflict", "An incompatible workspace maintenance run is already open.", {
    currentRunId: current.id,
    currentRulebookVersion: current.rulebookVersion,
    currentScope: current.scope,
    currentStatus: current.status,
  });
}

export function createWorkspaceMaintenanceService({
  db,
  now: _now,
}: Options): WorkspaceMaintenanceService {
  async function findOpenRun(userId: string, domain: AssistantDomain): Promise<RunRow | undefined> {
    const [run] = await db
      .select()
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, userId),
          eq(workspaceMaintenanceRuns.domain, domain),
          inArray(workspaceMaintenanceRuns.status, [...openMaintenanceStatuses]),
        ),
      );
    return run;
  }

  function compatibleOrConflict(
    current: RunRow,
    scope: MaintenanceScope,
    rulebookVersion: string,
    host?: MaintenanceHostBinding,
  ): MaintenanceRun {
    if (
      current.domain === "mail" &&
      ((current.automationScheduleId ?? null) !== (host?.automationScheduleId ?? null) ||
        (current.authorizationConnectionId ?? null) !== (host?.authorizationConnectionId ?? null))
    )
      throw new AppError(
        "conflict",
        "Resume this Mail run through its original host or manual workflow.",
      );
    if (current.rulebookVersion !== rulebookVersion || !jsonMatches(current.scope, scope)) {
      throw incompatibleRun(current);
    }
    return serializeRun(current);
  }

  async function fenceClaim(
    transaction: Parameters<Parameters<Database["transaction"]>[0]>[0],
    input: { claimId: string; runId: string },
    update: FencedRunUpdate,
  ): Promise<RunRow> {
    const [run] = await transaction
      .update(workspaceMaintenanceRuns)
      .set({ ...update, updatedAt: sql`NOW()` })
      .where(
        and(
          eq(workspaceMaintenanceRuns.id, input.runId),
          eq(workspaceMaintenanceRuns.status, "running"),
          eq(workspaceMaintenanceRuns.leaseClaimId, input.claimId),
          sql`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
        ),
      )
      .returning();
    if (!run) {
      throw new AppError("conflict", "The workspace maintenance claim is no longer current.", {
        runId: input.runId,
      });
    }
    return run;
  }

  return {
    async createOrResume(userId, domain, inputScope, rulebookVersion, host) {
      const scope = maintenanceScopeSchema.parse(inputScope);
      const existing = await findOpenRun(userId, domain);
      if (existing) return compatibleOrConflict(existing, scope, rulebookVersion, host);
      const [created] = await db
        .insert(workspaceMaintenanceRuns)
        .values({
          ...host,
          domain,
          rulebookVersion,
          scope,
          status: "queued",
          updatedAt: sql`NOW()`,
          userId,
        })
        .onConflictDoNothing()
        .returning();
      if (created) return serializeRun(created);
      const raced = await findOpenRun(userId, domain);
      if (!raced)
        throw new AppError(
          "conflict",
          "A concurrent workspace maintenance run changed before it could be resumed.",
        );
      return compatibleOrConflict(raced, scope, rulebookVersion, host);
    },

    async getHostBinding(runId) {
      const [run] = await db
        .select({
          automationScheduleId: workspaceMaintenanceRuns.automationScheduleId,
          authorizationConnectionId: workspaceMaintenanceRuns.authorizationConnectionId,
        })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, runId));
      return run?.automationScheduleId && run.authorizationConnectionId
        ? {
            automationScheduleId: run.automationScheduleId,
            authorizationConnectionId: run.authorizationConnectionId,
          }
        : undefined;
    },

    async claim(runId, domain) {
      const claimId = randomUUID();
      const [run] = await db
        .update(workspaceMaintenanceRuns)
        .set({
          leaseClaimId: claimId,
          leaseExpiresAt: sql`NOW() + ${leaseMilliseconds} * INTERVAL '1 millisecond'`,
          retryAt: null,
          status: "running",
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, runId),
            domain ? eq(workspaceMaintenanceRuns.domain, domain) : undefined,
            or(
              eq(workspaceMaintenanceRuns.status, "queued"),
              and(
                eq(workspaceMaintenanceRuns.status, "failed_recoverable"),
                sql`${workspaceMaintenanceRuns.retryAt} <= NOW()`,
              ),
              and(
                eq(workspaceMaintenanceRuns.status, "running"),
                sql`${workspaceMaintenanceRuns.leaseExpiresAt} <= NOW()`,
              ),
            ),
          ),
        )
        .returning();
      return run ? { claimId, run: serializeRun(run) } : null;
    },

    async checkpointAndRelease(input) {
      const [run] = await db
        .update(workspaceMaintenanceRuns)
        .set({
          checkpoint: input.checkpoint,
          leaseClaimId: null,
          leaseExpiresAt: null,
          status: input.status ?? "queued",
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, input.runId),
            eq(workspaceMaintenanceRuns.status, "running"),
            eq(workspaceMaintenanceRuns.leaseClaimId, input.claimId),
            sql`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning();
      if (!run) {
        throw new AppError("conflict", "The workspace maintenance claim is no longer current.", {
          runId: input.runId,
        });
      }
      return serializeRun(run);
    },

    async completeStep(input) {
      await db.transaction(async (transaction) => {
        await fenceClaim(transaction, input, {
          checkpoint: { completedStep: input.step },
        });
        const existing = await transaction
          .select()
          .from(workspaceMaintenanceSteps)
          .where(
            and(
              eq(workspaceMaintenanceSteps.runId, input.runId),
              or(
                eq(workspaceMaintenanceSteps.stepName, input.step),
                eq(workspaceMaintenanceSteps.idempotencyKey, input.idempotencyKey),
              ),
            ),
          );
        const existingByStep = existing.find((row) => row.stepName === input.step);
        const existingByIdempotencyKey = existing.find(
          (row) => row.idempotencyKey === input.idempotencyKey,
        );
        if (existingByStep?.status === "completed") {
          if (
            existingByStep.id === existingByIdempotencyKey?.id &&
            jsonMatches(existingByStep.safeResult, input.result)
          ) {
            return;
          }
          throw new AppError(
            "conflict",
            "The maintenance step name or idempotency key was already used.",
            { runId: input.runId, step: input.step },
          );
        }
        if (existingByIdempotencyKey) {
          throw new AppError(
            "conflict",
            "The maintenance step name or idempotency key was already used.",
            { runId: input.runId, step: input.step },
          );
        }
        if (existingByStep) {
          await transaction
            .update(workspaceMaintenanceSteps)
            .set({
              attemptClaimId: input.claimId,
              attemptCount: sql`${workspaceMaintenanceSteps.attemptCount} + 1`,
              idempotencyKey: input.idempotencyKey,
              safeError: null,
              safeResult: input.result,
              status: "completed",
              updatedAt: sql`NOW()`,
            })
            .where(eq(workspaceMaintenanceSteps.id, existingByStep.id));
          return;
        }
        await transaction.insert(workspaceMaintenanceSteps).values({
          idempotencyKey: input.idempotencyKey,
          attemptClaimId: input.claimId,
          runId: input.runId,
          safeResult: input.result,
          status: "completed",
          stepName: input.step,
          updatedAt: sql`NOW()`,
        });
      });
    },

    async failStep(input) {
      const safeError = { code: input.code, message: input.safeMessage };
      const status = input.recoverable ? "failed_recoverable" : "failed_terminal";
      await db.transaction(async (transaction) => {
        const [existing] = await transaction
          .select()
          .from(workspaceMaintenanceSteps)
          .where(
            and(
              eq(workspaceMaintenanceSteps.runId, input.runId),
              eq(workspaceMaintenanceSteps.stepName, input.step),
            ),
          );
        if (existing?.attemptClaimId === input.claimId) {
          if (existing.status === status && jsonMatches(existing.safeError, safeError)) return;
          throw new AppError(
            "conflict",
            "The maintenance failure was already recorded with different content.",
            { runId: input.runId, step: input.step },
          );
        }
        await fenceClaim(transaction, input, {
          lastSafeError: safeError,
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt: input.recoverable
            ? sql`NOW() + ${recoverableRetryMilliseconds} * INTERVAL '1 millisecond'`
            : null,
          status,
        });
        if (existing?.status === "completed") {
          throw new AppError(
            "conflict",
            "A completed maintenance step cannot be replaced by a failure.",
            { runId: input.runId, step: input.step },
          );
        }
        if (existing) {
          await transaction
            .update(workspaceMaintenanceSteps)
            .set({
              attemptCount: sql`${workspaceMaintenanceSteps.attemptCount} + 1`,
              attemptClaimId: input.claimId,
              safeError,
              safeResult: null,
              status,
              updatedAt: sql`NOW()`,
            })
            .where(eq(workspaceMaintenanceSteps.id, existing.id));
          return;
        }
        await transaction.insert(workspaceMaintenanceSteps).values({
          idempotencyKey: `failure:${input.step}`,
          attemptClaimId: input.claimId,
          runId: input.runId,
          safeError,
          status,
          stepName: input.step,
          updatedAt: sql`NOW()`,
        });
      });
    },

    async getOwnedRun(userId, runId) {
      const [run] = await db
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(eq(workspaceMaintenanceRuns.id, runId), eq(workspaceMaintenanceRuns.userId, userId)),
        )
        .limit(1);
      if (!run) throw new AppError("not_found", "The workspace maintenance run was not found.");
      return serializeRun(run);
    },

    async listBlockedRuns(domain, input) {
      const boundedLimit = Math.max(1, Math.min(100, Math.trunc(input.limit)));
      const idleMilliseconds = Math.max(0, Math.trunc(input.idleMilliseconds));
      const rows = await db
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.domain, domain),
            eq(workspaceMaintenanceRuns.status, "blocked"),
            // A host-bound Mail run is resumed only through its host's exact-run retry.
            domain === "mail"
              ? sql`${workspaceMaintenanceRuns.automationScheduleId} IS NULL`
              : undefined,
            input.afterId ? gt(workspaceMaintenanceRuns.id, input.afterId) : undefined,
            sql`${workspaceMaintenanceRuns.updatedAt} <= NOW() - ${idleMilliseconds} * INTERVAL '1 millisecond'`,
          ),
        )
        .orderBy(asc(workspaceMaintenanceRuns.id))
        .limit(boundedLimit);
      return rows.map(serializeRun);
    },

    async listDueRunIds(domain, limit) {
      const boundedLimit = Math.max(1, Math.min(100, Math.trunc(limit)));
      const rows = await db
        .select({ id: workspaceMaintenanceRuns.id })
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.domain, domain),
            domain === "mail"
              ? sql`${workspaceMaintenanceRuns.automationScheduleId} IS NULL`
              : undefined,
            or(
              eq(workspaceMaintenanceRuns.status, "queued"),
              and(
                eq(workspaceMaintenanceRuns.status, "failed_recoverable"),
                sql`${workspaceMaintenanceRuns.retryAt} <= NOW()`,
              ),
              and(
                eq(workspaceMaintenanceRuns.status, "running"),
                sql`${workspaceMaintenanceRuns.leaseExpiresAt} <= NOW()`,
              ),
            ),
          ),
        )
        .orderBy(asc(workspaceMaintenanceRuns.updatedAt), asc(workspaceMaintenanceRuns.id))
        .limit(boundedLimit);
      return rows.map((row) => row.id);
    },

    async listStepRecords(runId) {
      const rows = await db
        .select()
        .from(workspaceMaintenanceSteps)
        .where(eq(workspaceMaintenanceSteps.runId, runId))
        .orderBy(asc(workspaceMaintenanceSteps.createdAt), asc(workspaceMaintenanceSteps.id));
      return rows.map((row) => ({
        idempotencyKey: row.idempotencyKey,
        result: row.safeResult ?? null,
        status: row.status,
        step: row.stepName,
      }));
    },

    async releaseForRetry(input) {
      const [run] = await db
        .update(workspaceMaintenanceRuns)
        .set({
          lastSafeError: { code: input.code, message: input.safeMessage },
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt: sql`NOW() + ${recoverableRetryMilliseconds} * INTERVAL '1 millisecond'`,
          status: "failed_recoverable",
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, input.runId),
            eq(workspaceMaintenanceRuns.status, "running"),
            eq(workspaceMaintenanceRuns.leaseClaimId, input.claimId),
            sql`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning();
      if (!run) {
        throw new AppError("conflict", "The workspace maintenance claim is no longer current.", {
          runId: input.runId,
        });
      }
      return serializeRun(run);
    },

    async renewClaim(input) {
      const [run] = await db
        .update(workspaceMaintenanceRuns)
        .set({
          leaseExpiresAt: sql`clock_timestamp() + ${leaseMilliseconds} * INTERVAL '1 millisecond'`,
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, input.runId),
            eq(workspaceMaintenanceRuns.status, "running"),
            eq(workspaceMaintenanceRuns.leaseClaimId, input.claimId),
            sql`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning();
      if (!run) {
        throw new AppError("conflict", "The workspace maintenance claim is no longer current.", {
          runId: input.runId,
        });
      }
      return serializeRun(run);
    },

    async reviseCompletedStep(input) {
      await db.transaction(async (transaction) => {
        await fenceClaim(transaction, input, {
          checkpoint: { completedStep: input.step },
        });
        const [step] = await transaction
          .update(workspaceMaintenanceSteps)
          .set({
            attemptClaimId: input.claimId,
            attemptCount: sql`${workspaceMaintenanceSteps.attemptCount} + 1`,
            safeResult: input.result,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(workspaceMaintenanceSteps.runId, input.runId),
              eq(workspaceMaintenanceSteps.stepName, input.step),
              eq(workspaceMaintenanceSteps.idempotencyKey, input.idempotencyKey),
              eq(workspaceMaintenanceSteps.status, "completed"),
            ),
          )
          .returning();
        if (!step) {
          throw new AppError(
            "conflict",
            "The completed maintenance step no longer matches the revision evidence.",
            { runId: input.runId, step: input.step },
          );
        }
      });
    },

    async requeue(input) {
      if (input.expectedStatus !== "blocked" && input.expectedStatus !== "awaiting_approval") {
        throw new AppError(
          "invalid_request",
          "Only blocked or awaiting-approval maintenance runs can be requeued.",
        );
      }
      const [run] = await db
        .update(workspaceMaintenanceRuns)
        .set({
          lastSafeError: null,
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt: null,
          settledResult: null,
          status: "queued",
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, input.runId),
            eq(workspaceMaintenanceRuns.status, input.expectedStatus),
            eq(workspaceMaintenanceRuns.rulebookVersion, input.expectedRulebookVersion),
          ),
        )
        .returning();
      if (!run) {
        throw new AppError(
          "conflict",
          "The workspace maintenance run no longer matches the requeue evidence.",
          { runId: input.runId },
        );
      }
      return serializeRun(run);
    },

    async restartBlocked(input) {
      return db.transaction(async (transaction) => {
        const [superseded] = await transaction
          .update(workspaceMaintenanceRuns)
          .set({
            leaseClaimId: null,
            leaseExpiresAt: null,
            retryAt: null,
            settledResult: sql`COALESCE(${workspaceMaintenanceRuns.settledResult}, '{}'::jsonb) || ${{
              recovery: input.recovery ?? "superseded_by_manual_retry",
            }}::jsonb`,
            status: "failed_terminal",
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(workspaceMaintenanceRuns.id, input.runId),
              eq(workspaceMaintenanceRuns.status, "blocked"),
              eq(workspaceMaintenanceRuns.rulebookVersion, input.expectedRulebookVersion),
            ),
          )
          .returning();
        if (!superseded) {
          throw new AppError(
            "conflict",
            "The blocked workspace maintenance run no longer matches the restart evidence.",
            { runId: input.runId },
          );
        }
        let successor: typeof superseded | undefined;
        try {
          [successor] = await transaction
            .insert(workspaceMaintenanceRuns)
            .values({
              ...(superseded.domain === "mail"
                ? {
                    automationScheduleId: superseded.automationScheduleId,
                    authorizationConnectionId: superseded.authorizationConnectionId,
                  }
                : {}),
              domain: superseded.domain,
              rulebookVersion: input.successorRulebookVersion ?? superseded.rulebookVersion,
              scope: superseded.scope,
              status: "queued",
              updatedAt: sql`NOW()`,
              userId: superseded.userId,
            })
            .returning();
        } catch (error) {
          if (isUniqueViolation(error, "workspace_maintenance_runs_open_user_domain_idx")) {
            throw new AppError(
              "conflict",
              "A concurrent workspace maintenance run was created during restart.",
              { runId: input.runId },
            );
          }
          throw error;
        }
        if (!successor) {
          throw new AppError("internal_error", "The replacement maintenance run was not created.");
        }
        if (input.audit) {
          await transaction.insert(auditEvents).values(
            auditValues({
              ...input.audit,
              after: {
                recovery: input.recovery ?? "superseded_by_manual_retry",
                status: "failed_terminal",
                successorRunId: successor.id,
                successorStatus: successor.status,
              },
              before: { rulebookVersion: input.expectedRulebookVersion, status: "blocked" },
              entityId: superseded.id,
              entityType: "workspace_maintenance_run",
            }),
          );
        }
        return serializeRun(successor);
      });
    },

    async settle(input) {
      const [run] = await db
        .update(workspaceMaintenanceRuns)
        .set({
          lastSafeError: null,
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt:
            input.status === "failed_recoverable"
              ? sql`NOW() + ${recoverableRetryMilliseconds} * INTERVAL '1 millisecond'`
              : null,
          settledResult: input.result,
          status: input.status,
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, input.runId),
            eq(workspaceMaintenanceRuns.status, "running"),
            eq(workspaceMaintenanceRuns.leaseClaimId, input.claimId),
            sql`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
          ),
        )
        .returning();
      if (!run) {
        throw new AppError("conflict", "The workspace maintenance claim is no longer current.", {
          runId: input.runId,
        });
      }
      return serializeRun(run);
    },
  };
}

/** A run must sit unchanged this long before a sweep re-checks it, so re-blocking cannot thrash. */
const blockedRunIdleMilliseconds = 15 * 60_000;
/** Re-checks read whole workspace status, so one process sweeps at most this often. */
const blockedSweepSpacingMilliseconds = 5 * 60_000;

export type BlockedRunSweepResult<Outcome extends string> = {
  evaluated: number;
  failed: number;
} & Record<Outcome, number>;

/**
 * The scheduled re-check of parked runs for one domain. Nothing else revisits a blocked run, so
 * without it a run stays blocked after its blockers clear. Each sweep continues after the last run
 * it checked, so runs that stay blocked cannot starve later ones, and one failure (including the
 * listing itself) is counted without withholding the rest of the tick.
 */
export function createBlockedRunSweep<Outcome extends string>(options: {
  domain: AssistantDomain;
  outcomes: readonly Outcome[];
  now: () => Date;
  reconcile: (run: MaintenanceRun) => Promise<Outcome | "unchanged">;
  workspace: Pick<WorkspaceMaintenanceService, "listBlockedRuns">;
}) {
  let nextSweepAt = Number.NEGATIVE_INFINITY;
  let afterId: string | null = null;
  return async (limit: number): Promise<BlockedRunSweepResult<Outcome>> => {
    const tally: Record<string, number> = { evaluated: 0, failed: 0 };
    for (const outcome of options.outcomes) tally[outcome] = 0;
    const result = tally as BlockedRunSweepResult<Outcome>;
    const at = options.now().getTime();
    if (at < nextSweepAt) return result;
    nextSweepAt = at + blockedSweepSpacingMilliseconds;
    let candidates: MaintenanceRun[];
    try {
      candidates = await options.workspace.listBlockedRuns(options.domain, {
        afterId,
        idleMilliseconds: blockedRunIdleMilliseconds,
        limit,
      });
    } catch {
      tally.failed = 1;
      return result;
    }
    // A short page reached the end; the next sweep starts again from the first run.
    afterId = candidates.length < limit ? null : (candidates.at(-1)?.id ?? null);
    tally.evaluated = candidates.length;
    // One at a time: each re-check holds locks around a full workspace read.
    for (const candidate of candidates) {
      try {
        const outcome = await options.reconcile(candidate);
        if (outcome !== "unchanged") tally[outcome] = (tally[outcome] ?? 0) + 1;
      } catch {
        tally.failed = (tally.failed ?? 0) + 1;
      }
    }
    return result;
  };
}
