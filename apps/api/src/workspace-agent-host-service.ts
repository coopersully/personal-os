import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  type Database,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type AccessScope,
  automationHostScheduleSchema,
  type CoordinatorChannels,
  type LoadWorkspaceAgentInstructionsInput,
  type MaintenanceScope,
  nextScheduledAutomationHostSlot,
  type RegisterWorkspaceAgentHostInput,
  type SpecialistWorkspace,
  type WorkspaceAgentKey,
  workspaceAgents,
} from "@personal-os/domain";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { activeHostConnectionGrant, workspaceHostSchedules } from "./automation-host-grant.js";
import { coordinatorGrantScopes } from "./coordinator-grant.js";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";
import { answeredByLabel, workspaceChat } from "./workspace-chat.js";
import {
  createWorkspaceMaintenanceService,
  openMaintenanceStatuses,
} from "./workspace-maintenance-service.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** What differs between workspace agents. Everything else about hosting them is shared. */
export type WorkspaceAgentHostConfig = {
  /** Registry key (see workspace-agents.ts). */
  key: WorkspaceAgentKey;
  /**
   * The workspace whose channel and maintenance runs this agent owns. Null for the coordinator:
   * its chat is the main Agent Chat and it runs no workspace maintenance.
   */
  workspace: SpecialistWorkspace | null;
  /** Exact scope set that identifies this agent's host (see workspace-agents.ts). */
  scopes: readonly AccessScope[];
  /**
   * The calling grant must hold exactly `scopes`, no more. The coordinator and Calendar read other
   * workspaces, so a broader grant could write where they must not.
   */
  exactGrant?: boolean;
  /** Person-facing workspace noun used in messages, such as "Mail". */
  noun: string;
  /** Label saved on a new registration, such as "Mail agent". */
  label: string;
  /** Older labels to show as `label`. */
  retiredLabels?: readonly string[];
  /** Error when the calling connection lacks `scopes`. */
  accessMessage: string;
  /** Advisory lock namespace; kept per agent so existing locks keep their meaning. */
  lockPrefix: string;
  /** Audit entity type for the host and for its maintenance runs, and the action prefix. */
  audit: { host: string; run: string; prefix: string };
  instructionVersion: number;
  installInstructions: string;
  bootstrap(scheduleId: string, version: number): string;
  /** Instructions returned on every load, after the host has been bound. */
  instructions(host: { scheduleId: string; expectedVersion: number }): string;
  readChannels?(
    tx: Tx,
    principal: Principal,
    context: { requestId: string; cutoff: Date },
  ): Promise<{ channels: CoordinatorChannels; expiresAt: Date | null }>;
  /** Commit a redacted denial after the failed observation transaction rolls back. */
  onChannelDenied?(
    tx: Tx,
    principal: Principal,
    context: { requestId: string; cutoff: Date },
  ): Promise<void>;
  /** Called inside the transaction when the owner's chat message is first saved. */
  onChatSent?(tx: Tx, userId: string, text: string): Promise<void>;
};

export function createWorkspaceAgentHostService(
  db: Database,
  now: () => Date,
  config: WorkspaceAgentHostConfig,
) {
  const agentSchedules = workspaceHostSchedules(config);
  // This signal only shortens an existing host wait. PostgreSQL remains authoritative.
  const chatArrivals = new EventEmitter();
  function ownWorkspace(): SpecialistWorkspace {
    if (!config.workspace)
      throw new AppError("not_found", `The ${config.noun} agent has no workspace channel.`);
    return config.workspace;
  }
  const exactGrant = config.key === "coordinator" || config.exactGrant === true;
  const grantScopes =
    config.key === "coordinator"
      ? coordinatorGrantScopes
      : exactGrant
        ? sql`${accessTokens.scopes} @> ${JSON.stringify(config.scopes)}::jsonb AND ${accessTokens.scopes} <@ ${JSON.stringify(config.scopes)}::jsonb`
        : sql`${accessTokens.scopes} @> ${JSON.stringify(config.scopes)}::jsonb`;
  function liveGrant(at: Date) {
    return sql<boolean>`EXISTS (${db
      .select({ id: accessTokens.id })
      .from(accessTokens)
      .where(
        and(
          eq(accessTokens.userId, automationHostSchedules.userId),
          eq(
            accessTokens.authorizationConnectionId,
            automationHostSchedules.authorizationConnectionId,
          ),
          activeHostConnectionGrant(at),
          grantScopes,
        ),
      )})`;
  }
  async function connection(tx: Tx, principal: Principal, at: Date) {
    const id = principal.authorizationConnectionId;
    if (
      principal.actorType !== "agent" ||
      !id ||
      (exactGrant && principal.scopes.size !== config.scopes.length) ||
      !config.scopes.every((scope) => principal.scopes.has(scope))
    )
      throw new AppError("forbidden", config.accessMessage);
    const [grant] = await tx
      .select({ id: accessTokens.id })
      .from(accessTokens)
      .where(
        and(
          eq(accessTokens.userId, principal.userId),
          eq(accessTokens.authorizationConnectionId, id),
          eq(accessTokens.id, principal.actorId),
          isNull(accessTokens.revokedAt),
          or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, at)),
          grantScopes,
        ),
      )
      .for("share")
      .limit(1);
    if (!grant)
      throw new AppError("forbidden", `The ${config.noun} connection is no longer authorized.`);
    return id;
  }
  async function boundHost(
    tx: Tx,
    principal: Principal,
    input: Pick<LoadWorkspaceAgentInstructionsInput, "scheduleId" | "expectedVersion">,
    at: Date,
  ) {
    const connectionId = await connection(tx, principal, at);
    const [row] = await tx
      .select()
      .from(automationHostSchedules)
      .where(
        and(
          agentSchedules,
          eq(automationHostSchedules.id, input.scheduleId),
          eq(automationHostSchedules.userId, principal.userId),
          eq(automationHostSchedules.authorizationConnectionId, connectionId),
        ),
      )
      .for("update");
    if (!row)
      throw new AppError(
        "not_found",
        `This ${config.noun} agent isn’t registered on this connection.`,
      );
    const saved = row.schedule;
    if (saved.state !== "active" || saved.version !== input.expectedVersion)
      throw new AppError(
        "conflict",
        `This ${config.noun} agent’s setup changed. Refresh and try again.`,
      );
    return row;
  }
  async function retireRun(
    tx: Tx,
    principal: Principal,
    scheduleId: string,
    reason: "owner_cancelled" | "host_unavailable",
  ) {
    if (!config.workspace) return null;
    const [open] = await tx
      .select({
        id: workspaceMaintenanceRuns.id,
        liveLease: sql<boolean>`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
      })
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, principal.userId),
          eq(workspaceMaintenanceRuns.domain, ownWorkspace()),
          eq(workspaceMaintenanceRuns.automationScheduleId, scheduleId),
          inArray(workspaceMaintenanceRuns.status, [...openMaintenanceStatuses]),
        ),
      )
      .for("update");
    if (!open) return null;
    if (open.liveLease)
      throw new AppError(
        "conflict",
        `This ${config.noun} run is executing. Wait for it to finish or for its lease to expire.`,
      );
    await tx
      .update(workspaceMaintenanceRuns)
      .set({
        status: "failed_terminal",
        retryAt: null,
        leaseClaimId: null,
        leaseExpiresAt: null,
        lastSafeError: {
          code: reason,
          message: `The ${config.noun} agent that started this is no longer available.`,
        },
        settledResult: sql`COALESCE(${workspaceMaintenanceRuns.settledResult}, '{}'::jsonb) || ${JSON.stringify({ recovery: reason, summary: `The original ${config.noun} run was retired. Its recorded work is preserved.` })}::jsonb`,
        updatedAt: now(),
      })
      .where(eq(workspaceMaintenanceRuns.id, open.id));
    await tx.insert(auditEvents).values(
      auditValues({
        principal,
        requestId: randomUUID(),
        entityType: config.audit.run,
        entityId: open.id,
        action: `${config.audit.prefix}.run_retired`,
        before: { scheduleId },
        after: { reason },
      }),
    );
    return open.id;
  }
  async function retireOrphan(tx: Tx, principal: Principal, newScheduleId: string) {
    if (!config.workspace) return;
    const [old] = await tx
      .select({
        id: automationHostSchedules.id,
        connectionId: automationHostSchedules.authorizationConnectionId,
        state: sql<string>`${automationHostSchedules.schedule}->>'state'`,
      })
      .from(workspaceMaintenanceRuns)
      .innerJoin(
        automationHostSchedules,
        and(
          eq(automationHostSchedules.id, workspaceMaintenanceRuns.automationScheduleId),
          eq(automationHostSchedules.userId, workspaceMaintenanceRuns.userId),
          agentSchedules,
        ),
      )
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, principal.userId),
          eq(workspaceMaintenanceRuns.domain, ownWorkspace()),
          inArray(workspaceMaintenanceRuns.status, [...openMaintenanceStatuses]),
        ),
      );
    if (!old || old.id === newScheduleId) return;
    if (old.state === "active") {
      const [live] = await tx
        .select({ id: accessTokens.id })
        .from(accessTokens)
        .where(
          and(
            eq(accessTokens.userId, principal.userId),
            eq(accessTokens.authorizationConnectionId, old.connectionId),
            activeHostConnectionGrant(now()),
            grantScopes,
          ),
        )
        .limit(1);
      if (live) return;
    }
    await retireRun(tx, principal, old.id, "host_unavailable");
  }
  function nextSlot(next: string | undefined, at: Date) {
    if (!next || Date.parse(next) <= at.getTime())
      throw new AppError("invalid_request", "Provide the actual next future Codex invocation.");
    return next;
  }
  return {
    /**
     * Run `work` inside one transaction bound to this agent's own live registration on the calling
     * connection. Workspace writes made by the agent go through here so a revoked or replaced
     * registration can never write.
     */
    asHost<T>(
      principal: Principal,
      host: Pick<LoadWorkspaceAgentInstructionsInput, "scheduleId" | "expectedVersion">,
      work: (tx: Tx, row: typeof automationHostSchedules.$inferSelect) => Promise<T>,
    ) {
      return db.transaction(async (tx) => work(tx, await boundHost(tx, principal, host, now())));
    },
    /**
     * Bind the agent's own live registration inside a transaction someone else opened, such as a
     * Tasks change whose record must commit with it. Locks the registration row.
     */
    bind(
      tx: Tx,
      principal: Principal,
      host: Pick<LoadWorkspaceAgentInstructionsInput, "scheduleId" | "expectedVersion">,
    ) {
      return boundHost(tx, principal, host, now());
    },
    chatHistory(userId: string, before?: string) {
      return db.transaction(async (tx) => {
        const history = await workspaceChat(tx, userId, ownWorkspace()).history(before);
        const [active] = await tx
          .select({ id: automationHostSchedules.id })
          .from(automationHostSchedules)
          .where(
            and(
              agentSchedules,
              eq(automationHostSchedules.userId, userId),
              liveGrant(now()),
              sql`${automationHostSchedules.schedule}->>'state' = 'active'`,
            ),
          )
          .limit(1);
        return { ...history, upkeepConnected: !!active };
      });
    },
    async sendChat(userId: string, id: string, text: string) {
      const receipt = await db.transaction(async (tx) => {
        const result = await workspaceChat(tx, userId, ownWorkspace()).send(id, text);
        if (result.created) await config.onChatSent?.(tx, userId, text);
        return result;
      });
      if (receipt.created) chatArrivals.emit(userId);
      return { id: receipt.id };
    },
    async hostChat(
      principal: Principal,
      host: Pick<LoadWorkspaceAgentInstructionsInput, "scheduleId" | "expectedVersion">,
      reply?: { deliveryId: string; messageId: string; text: string },
      waitSeconds = 0,
      signal?: AbortSignal,
    ) {
      const read = (answer?: { deliveryId: string; messageId: string; text: string }) =>
        db.transaction(async (tx) => {
          const row = await boundHost(tx, principal, host, now());
          const workspace = ownWorkspace();
          const chat = workspaceChat(tx, principal.userId, workspace);
          if (answer) {
            const saved = await chat.reply(
              host.scheduleId,
              answer.deliveryId,
              answer.messageId,
              answer.text,
              now(),
            );
            // The reply speaks as the workspace's agent and names the run that answered.
            return {
              pending: [],
              reply: {
                id: saved?.id ?? null,
                author: workspaceAgents[workspace].name,
                answeredBy: answeredByLabel(row.schedule),
              },
            };
          }
          const pending = await chat.claim(host.scheduleId, now());
          return pending.length ? { pending, recent: await chat.recent() } : { pending };
        });
      if (reply || !waitSeconds) return read(reply);
      let wake!: () => void;
      const arrival = new Promise<void>((resolve) => {
        wake = resolve;
      });
      // Subscribe before the first read so a commit between checking and waiting is visible.
      chatArrivals.once(principal.userId, wake);
      const timeout = setTimeout(wake, waitSeconds * 1000);
      signal?.addEventListener("abort", wake, { once: true });
      try {
        signal?.throwIfAborted();
        const result = await read();
        if (result.pending.length) return result;
        await arrival;
        signal?.throwIfAborted();
        return await read();
      } finally {
        clearTimeout(timeout);
        chatArrivals.off(principal.userId, wake);
        signal?.removeEventListener("abort", wake);
      }
    },
    async setup(principal: Principal) {
      const connectionId = principal.authorizationConnectionId;
      if (principal.actorType === "agent" && !connectionId)
        return { bootstrap: config.installInstructions, schedules: [] };
      const rows = await db
        .select({ schedule: automationHostSchedules.schedule, authorized: liveGrant(now()) })
        .from(automationHostSchedules)
        .where(
          and(
            agentSchedules,
            eq(automationHostSchedules.userId, principal.userId),
            principal.actorType === "agent" && connectionId
              ? eq(automationHostSchedules.authorizationConnectionId, connectionId)
              : undefined,
          ),
        );
      return {
        bootstrap: config.installInstructions,
        schedules: rows.map(({ schedule: stored, authorized }) => {
          const schedule = config.retiredLabels?.includes(stored.label)
            ? { ...stored, label: config.label }
            : stored;
          return !authorized && schedule.state === "active"
            ? automationHostScheduleSchema.parse({
                ...schedule,
                state: "revoked",
                nextExpectedAt: null,
              })
            : schedule;
        }),
      };
    },
    async register(
      principal: Principal,
      input: RegisterWorkspaceAgentHostInput,
      requestId: string,
    ) {
      return db.transaction(async (tx) => {
        const at = now(),
          connectionId = await connection(tx, principal, at);
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`${config.lockPrefix}:${principal.userId}:${connectionId}`},0))`,
        );
        const [existing] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              agentSchedules,
              eq(automationHostSchedules.userId, principal.userId),
              eq(automationHostSchedules.authorizationConnectionId, connectionId),
              sql`${automationHostSchedules.schedule}->>'hostAutomationId' = ${input.hostAutomationId}`,
              sql`${automationHostSchedules.schedule}->>'hostSurface' = ${input.hostSurface}`,
            ),
          )
          .for("update");
        if (existing) {
          if (
            existing.schedule.state !== "active" ||
            !sameTrigger(existing.schedule.trigger, input.trigger)
          )
            throw new AppError(
              "conflict",
              "This host already has a different saved configuration.",
            );
          return {
            schedule: existing.schedule,
            bootstrap: config.bootstrap(existing.id, existing.schedule.version),
          };
        }
        const id = randomUUID();
        const schedule = automationHostScheduleSchema.parse({
          id,
          tenantAuthorizationConnectionId: connectionId,
          label: config.label,
          effectiveScopes: [...config.scopes],
          version: 1,
          createdAt: at.toISOString(),
          updatedAt: at.toISOString(),
          lastObservedAt: null,
          hostSurface: input.hostSurface,
          hostAutomationId: input.hostAutomationId,
          trigger: input.trigger,
          state: "active",
          nextExpectedAt:
            input.hostSurface === "codex_desktop"
              ? nextSlot(input.nextExpectedAt, at)
              : nextScheduledAutomationHostSlot(input.trigger, at),
        });
        await tx.insert(automationHostSchedules).values({
          id,
          userId: principal.userId,
          authorizationConnectionId: connectionId,
          schedule,
        });
        await tx.insert(auditEvents).values(
          auditValues({
            principal,
            requestId,
            action: `${config.audit.prefix}.register`,
            entityType: config.audit.host,
            entityId: id,
            before: null,
            after: { version: schedule.version, hostSurface: schedule.hostSurface },
          }),
        );
        return { schedule, bootstrap: config.bootstrap(id, schedule.version) };
      });
    },
    async cancel(principal: Principal, id: string, expectedVersion: number, requestId: string) {
      if (principal.actorType !== "user" || principal.userId !== principal.actorId)
        throw new AppError("forbidden", `Only the owner may disconnect a ${config.noun} agent.`);
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              agentSchedules,
              eq(automationHostSchedules.userId, principal.userId),
              eq(automationHostSchedules.id, id),
            ),
          )
          .for("update");
        if (!row) throw new AppError("not_found", `${config.noun} agent not found.`);
        const saved = row.schedule;
        if (
          saved.state === "revoked" &&
          (expectedVersion === saved.version || expectedVersion === saved.version - 1)
        ) {
          const [receipt] = await tx
            .select({ retiredRunId: sql<string | null>`${auditEvents.after}->>'retiredRunId'` })
            .from(auditEvents)
            .where(
              and(
                eq(auditEvents.userId, principal.userId),
                eq(auditEvents.entityType, config.audit.host),
                eq(auditEvents.entityId, id),
                eq(auditEvents.action, `${config.audit.prefix}.disconnect`),
              ),
            )
            .limit(1);
          return { schedule: saved, retiredRunId: receipt?.retiredRunId ?? null };
        }
        if (saved.state !== "active" || expectedVersion !== saved.version)
          throw new AppError(
            "conflict",
            `This ${config.noun} agent’s registration changed. Refresh before disconnecting.`,
          );
        const retiredRunId = await retireRun(tx, principal, id, "owner_cancelled");
        const at = now();
        const schedule = automationHostScheduleSchema.parse({
          ...saved,
          state: "revoked",
          nextExpectedAt: null,
          version: saved.version + 1,
          updatedAt: at.toISOString(),
        });
        await tx
          .update(automationHostSchedules)
          .set({ schedule, updatedAt: at })
          .where(eq(automationHostSchedules.id, id));
        await tx.insert(auditEvents).values(
          auditValues({
            principal,
            requestId,
            action: `${config.audit.prefix}.disconnect`,
            entityType: config.audit.host,
            entityId: id,
            before: { version: saved.version },
            after: { version: schedule.version, retiredRunId },
          }),
        );
        return { schedule, retiredRunId };
      });
    },
    async beginRun(
      principal: Principal,
      host: { scheduleId: string; expectedVersion: number; runId?: string | undefined },
      scope: MaintenanceScope,
      rulebookVersion: string,
    ) {
      return db.transaction(async (tx) => {
        const row = await boundHost(tx, principal, host, now());
        const workspace = createWorkspaceMaintenanceService({ db: tx, now });
        if (host.runId) {
          const [record] = await tx
            .select({ id: workspaceMaintenanceRuns.id })
            .from(workspaceMaintenanceRuns)
            .where(
              and(
                eq(workspaceMaintenanceRuns.userId, principal.userId),
                eq(workspaceMaintenanceRuns.id, host.runId),
                eq(workspaceMaintenanceRuns.domain, ownWorkspace()),
                eq(workspaceMaintenanceRuns.automationScheduleId, row.id),
                eq(
                  workspaceMaintenanceRuns.authorizationConnectionId,
                  row.authorizationConnectionId,
                ),
                eq(workspaceMaintenanceRuns.scope, scope),
              ),
            )
            .for("share");
          if (!record)
            throw new AppError(
              "not_found",
              `This run does not belong to the supplied ${config.noun} host and scope.`,
            );
          return workspace.getOwnedRun(principal.userId, record.id);
        }
        await retireOrphan(tx, principal, row.id);
        return workspace.createOrResume(principal.userId, ownWorkspace(), scope, rulebookVersion, {
          automationScheduleId: row.id,
          authorizationConnectionId: row.authorizationConnectionId,
        });
      });
    },
    async load(
      principal: Principal,
      input: LoadWorkspaceAgentInstructionsInput,
      requestId: string,
    ) {
      // A client can choose x-request-id. A restricted reader that records disclosures gets a
      // trusted correlation ID; other hosts keep the request ID for ordinary audit correlation.
      const loadId = config.onChannelDenied ? randomUUID() : requestId;
      let readCutoff: Date | undefined;
      const loading = db.transaction(async (tx) => {
        const at = new Date(now());
        readCutoff = at;
        const row = await boundHost(tx, principal, input, at),
          saved = row.schedule;
        if (
          saved.trigger.type === "event" ||
          (saved.trigger.type === "scheduled" && input.nextExpectedAt)
        )
          throw new AppError(
            "invalid_request",
            "The observation does not match this host cadence.",
          );
        const schedule = automationHostScheduleSchema.parse({
          ...saved,
          lastObservedAt: at.toISOString(),
          updatedAt: at.toISOString(),
          nextExpectedAt:
            saved.trigger.type === "scheduled"
              ? nextScheduledAutomationHostSlot(saved.trigger, at)
              : nextSlot(input.nextExpectedAt, at),
        });
        await tx
          .update(automationHostSchedules)
          .set({ schedule, updatedAt: at })
          .where(eq(automationHostSchedules.id, row.id));
        await tx.insert(auditEvents).values(
          auditValues({
            principal,
            requestId: loadId,
            entityId: row.id,
            entityType: config.audit.host,
            action: `${config.audit.prefix}.instructions_loaded`,
            before: null,
            after: {
              instructionVersion: config.instructionVersion,
              scheduleVersion: saved.version,
            },
          }),
        );
        const projection = await config.readChannels?.(tx, principal, {
          requestId: loadId,
          cutoff: at,
        });
        // Locks prevent replacement, not the passage of time while we stage evidence.
        if (projection) {
          await connection(tx, principal, now());
          if (projection.expiresAt !== null && !(projection.expiresAt > now())) {
            throw new AppError("forbidden", "Channel access expired during the read.");
          }
        }
        return {
          schedule,
          ...(projection ? { channels: projection.channels } : {}),
          version: config.instructionVersion,
          instructions: config.instructions({
            scheduleId: row.id,
            expectedVersion: saved.version,
          }),
        };
      });
      // Commit only a redacted denial once the observation and any staged sources roll back.
      return loading.catch(async (error: unknown) => {
        const cutoff = readCutoff;
        if (
          cutoff &&
          config.onChannelDenied &&
          error instanceof AppError &&
          error.code === "forbidden"
        ) {
          const record = config.onChannelDenied;
          await db.transaction((tx) => record(tx, principal, { requestId: loadId, cutoff }));
        }
        throw error;
      });
    },
  };
}

function sameTrigger(
  saved: import("@personal-os/domain").AutomationHostTrigger,
  incoming: RegisterWorkspaceAgentHostInput["trigger"],
) {
  if (saved.type === "scheduled" && incoming.type === "scheduled")
    return (
      saved.timeZone === incoming.timeZone &&
      saved.localTimes.join(",") === incoming.localTimes.join(",")
    );
  return (
    saved.type === "recurring" &&
    incoming.type === "recurring" &&
    saved.recurrence.everyMinutes === incoming.recurrence.everyMinutes &&
    saved.recurrence.timeZone === incoming.recurrence.timeZone
  );
}
