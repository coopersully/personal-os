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
  automationHostScheduleSchema,
  type LoadManagedMailHostInput,
  type MailMaintenanceRequest,
  type MaintenanceScope,
  managedMailHostScopes,
  nextScheduledAutomationHostSlot,
  type RegisterManagedMailHostInput,
} from "@personal-os/domain";
import { and, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { activeHostConnectionGrant } from "./automation-host-grant.js";
import { AppError } from "./errors.js";
import { recordMailDiscussion } from "./mail-chat-context.js";
import {
  MAIL_HOST_INSTRUCTION_VERSION,
  managedMailBootstrap,
  managedMailInstallInstructions,
  managedMailWorkflow,
} from "./mail-host-instructions.js";
import type { Principal } from "./types.js";
import { workspaceChat } from "./workspace-chat.js";
import {
  createWorkspaceMaintenanceService,
  openMaintenanceStatuses,
} from "./workspace-maintenance-service.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
const mailSchedules = sql`${automationHostSchedules.schedule}->'effectiveScopes' = ${JSON.stringify(managedMailHostScopes)}::jsonb`;

export function createManagedMailHostService(db: Database, now: () => Date) {
  // This signal only shortens an existing host wait. PostgreSQL remains authoritative.
  const chatArrivals = new EventEmitter();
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
          sql`${accessTokens.scopes} @> ${JSON.stringify(managedMailHostScopes)}::jsonb`,
        ),
      )})`;
  }
  async function connection(tx: Tx, principal: Principal, at: Date) {
    const id = principal.authorizationConnectionId;
    if (
      principal.actorType !== "agent" ||
      !id ||
      !managedMailHostScopes.every((scope) => principal.scopes.has(scope))
    )
      throw new AppError(
        "forbidden",
        "Use the original connected agent with Mail read and write access.",
      );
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
          sql`${accessTokens.scopes} @> ${JSON.stringify(managedMailHostScopes)}::jsonb`,
        ),
      )
      .for("share")
      .limit(1);
    if (!grant) throw new AppError("forbidden", "The Mail connection is no longer authorized.");
    return id;
  }
  async function boundHost(
    tx: Tx,
    principal: Principal,
    input: Pick<LoadManagedMailHostInput, "scheduleId" | "expectedVersion">,
    at: Date,
  ) {
    const connectionId = await connection(tx, principal, at);
    const [row] = await tx
      .select()
      .from(automationHostSchedules)
      .where(
        and(
          mailSchedules,
          eq(automationHostSchedules.id, input.scheduleId),
          eq(automationHostSchedules.userId, principal.userId),
          eq(automationHostSchedules.authorizationConnectionId, connectionId),
        ),
      )
      .for("update");
    if (!row)
      throw new AppError("not_found", "This Mail agent isn’t registered on this connection.");
    const saved = row.schedule;
    if (saved.state !== "active" || saved.version !== input.expectedVersion)
      throw new AppError("conflict", "This Mail agent’s setup changed. Refresh and try again.");
    return row;
  }
  async function retireRun(
    tx: Tx,
    principal: Principal,
    scheduleId: string,
    reason: "owner_cancelled" | "host_unavailable",
  ) {
    const [open] = await tx
      .select({
        id: workspaceMaintenanceRuns.id,
        liveLease: sql<boolean>`${workspaceMaintenanceRuns.leaseExpiresAt} > clock_timestamp()`,
      })
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, principal.userId),
          eq(workspaceMaintenanceRuns.domain, "mail"),
          eq(workspaceMaintenanceRuns.automationScheduleId, scheduleId),
          inArray(workspaceMaintenanceRuns.status, [...openMaintenanceStatuses]),
        ),
      )
      .for("update");
    if (!open) return null;
    if (open.liveLease)
      throw new AppError(
        "conflict",
        "This Mail run is executing. Wait for it to finish or for its lease to expire.",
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
          message: "The Mail agent that started this is no longer available.",
        },
        settledResult: sql`COALESCE(${workspaceMaintenanceRuns.settledResult}, '{}'::jsonb) || ${JSON.stringify({ recovery: reason, summary: "The original Mail run was retired. Its recorded work is preserved." })}::jsonb`,
        updatedAt: now(),
      })
      .where(eq(workspaceMaintenanceRuns.id, open.id));
    await tx.insert(auditEvents).values(
      auditValues({
        principal,
        requestId: randomUUID(),
        entityType: "mail_maintenance_run",
        entityId: open.id,
        action: "mail.host.run_retired",
        before: { scheduleId },
        after: { reason },
      }),
    );
    return open.id;
  }
  async function retireOrphan(tx: Tx, principal: Principal, newScheduleId: string) {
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
          mailSchedules,
        ),
      )
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, principal.userId),
          eq(workspaceMaintenanceRuns.domain, "mail"),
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
            sql`${accessTokens.scopes} @> ${JSON.stringify(managedMailHostScopes)}::jsonb`,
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
    chatHistory(userId: string, before?: string) {
      return db.transaction(async (tx) => {
        const history = await workspaceChat(tx, userId, "mail").history(before);
        const [active] = await tx
          .select({ id: automationHostSchedules.id })
          .from(automationHostSchedules)
          .where(
            and(
              mailSchedules,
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
        const result = await workspaceChat(tx, userId, "mail").send(id, text);
        if (result.created) await recordMailDiscussion(tx, userId, text);
        return result;
      });
      if (receipt.created) chatArrivals.emit(userId);
      return { id: receipt.id };
    },
    async hostChat(
      principal: Principal,
      host: Pick<LoadManagedMailHostInput, "scheduleId" | "expectedVersion">,
      reply?: { deliveryId: string; messageId: string; text: string },
      waitSeconds = 0,
      signal?: AbortSignal,
    ) {
      const read = (answer?: { deliveryId: string; messageId: string; text: string }) =>
        db.transaction(async (tx) => {
          await boundHost(tx, principal, host, now());
          const chat = workspaceChat(tx, principal.userId, "mail");
          if (answer) {
            await chat.reply(
              host.scheduleId,
              answer.deliveryId,
              answer.messageId,
              answer.text,
              now(),
            );
            return { pending: [] };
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
        return { bootstrap: managedMailInstallInstructions, schedules: [] };
      const rows = await db
        .select({ schedule: automationHostSchedules.schedule, authorized: liveGrant(now()) })
        .from(automationHostSchedules)
        .where(
          and(
            mailSchedules,
            eq(automationHostSchedules.userId, principal.userId),
            principal.actorType === "agent" && connectionId
              ? eq(automationHostSchedules.authorizationConnectionId, connectionId)
              : undefined,
          ),
        );
      return {
        bootstrap: managedMailInstallInstructions,
        schedules: rows.map(({ schedule: stored, authorized }) => {
          // Registrations made before the rename carry the retired "Manage Mail" label.
          const schedule =
            stored.label === "Manage Mail" ? { ...stored, label: "Mail agent" } : stored;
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
    async register(principal: Principal, input: RegisterManagedMailHostInput, requestId: string) {
      return db.transaction(async (tx) => {
        const at = now(),
          connectionId = await connection(tx, principal, at);
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`managed-mail:${principal.userId}:${connectionId}`},0))`,
        );
        const [existing] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              mailSchedules,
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
            bootstrap: managedMailBootstrap(existing.id, existing.schedule.version),
          };
        }
        const id = randomUUID();
        const schedule = automationHostScheduleSchema.parse({
          id,
          tenantAuthorizationConnectionId: connectionId,
          label: "Mail agent",
          effectiveScopes: [...managedMailHostScopes],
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
            action: "mail.host.register",
            entityType: "mail_host",
            entityId: id,
            before: null,
            after: { version: schedule.version, hostSurface: schedule.hostSurface },
          }),
        );
        return { schedule, bootstrap: managedMailBootstrap(id, schedule.version) };
      });
    },
    async cancel(principal: Principal, id: string, expectedVersion: number, requestId: string) {
      if (principal.actorType !== "user" || principal.userId !== principal.actorId)
        throw new AppError("forbidden", "Only the owner may disconnect a Mail agent.");
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              mailSchedules,
              eq(automationHostSchedules.userId, principal.userId),
              eq(automationHostSchedules.id, id),
            ),
          )
          .for("update");
        if (!row) throw new AppError("not_found", "Mail agent not found.");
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
                eq(auditEvents.entityType, "mail_host"),
                eq(auditEvents.entityId, id),
                eq(auditEvents.action, "mail.host.disconnect"),
              ),
            )
            .limit(1);
          return { schedule: saved, retiredRunId: receipt?.retiredRunId ?? null };
        }
        if (saved.state !== "active" || expectedVersion !== saved.version)
          throw new AppError(
            "conflict",
            "This Mail agent’s registration changed. Refresh before disconnecting.",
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
            action: "mail.host.disconnect",
            entityType: "mail_host",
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
      host: NonNullable<MailMaintenanceRequest["host"]>,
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
                eq(workspaceMaintenanceRuns.domain, "mail"),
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
              "This run does not belong to the supplied Mail host and scope.",
            );
          return workspace.getOwnedRun(principal.userId, record.id);
        }
        await retireOrphan(tx, principal, row.id);
        return workspace.createOrResume(principal.userId, "mail", scope, rulebookVersion, {
          automationScheduleId: row.id,
          authorizationConnectionId: row.authorizationConnectionId,
        });
      });
    },
    async load(principal: Principal, input: LoadManagedMailHostInput, requestId: string) {
      return db.transaction(async (tx) => {
        const at = now(),
          row = await boundHost(tx, principal, input, at),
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
            requestId,
            entityId: row.id,
            entityType: "mail_host",
            action: "mail.host.instructions_loaded",
            before: null,
            after: {
              instructionVersion: MAIL_HOST_INSTRUCTION_VERSION,
              scheduleVersion: saved.version,
            },
          }),
        );
        return {
          schedule,
          version: MAIL_HOST_INSTRUCTION_VERSION,
          instructions: `For this invocation pass host ${JSON.stringify({ scheduleId: row.id, expectedVersion: saved.version })} to maintain_mail.\n\n${managedMailWorkflow}`,
        };
      });
    },
  };
}

function sameTrigger(
  saved: import("@personal-os/domain").AutomationHostTrigger,
  incoming: RegisterManagedMailHostInput["trigger"],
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
