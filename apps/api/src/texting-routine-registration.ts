import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  type Database,
} from "@personal-os/database";
import { automationHostScheduleSchema, idSchema, textingAgentScopes } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ensureAgentAccount } from "./agent-account-service.js";
import { auditValues } from "./audit.js";
import { activeHostConnectionGrant } from "./automation-host-grant.js";
import { AppError } from "./errors.js";
import { decryptJson, encryptJson } from "./security.js";
import { lockTextingOwner } from "./texting-agent-authority.js";
import type { Principal } from "./types.js";

const inputSchema = z
  .object({
    connectionId: idSchema,
    triggerId: z.string().regex(/^trig_[A-Za-z0-9]{10,100}$/),
    token: z
      .string()
      .regex(/^sk-ant-oat01-[A-Za-z0-9_-]{10,500}$/, "Use the routine’s API trigger token."),
  })
  .strict();

export function textingRoutineRegistration({
  db,
  now,
  encryptionKey,
}: {
  db: Database;
  now: () => Date;
  encryptionKey: string;
}) {
  function owner(principal: Principal) {
    if (principal.actorType !== "user" || principal.actorId !== principal.userId)
      throw new AppError("forbidden", "Only the account owner can register a reply routine.");
    return principal.userId;
  }
  function eligibleGrant(userId: string) {
    return and(
      eq(accessTokens.userId, userId),
      activeHostConnectionGrant(now()),
      sql`${accessTokens.scopes} @> ${JSON.stringify(textingAgentScopes)}::jsonb`,
    );
  }
  return {
    async replyConnections(principal: Principal) {
      return db
        .selectDistinctOn([accessTokens.authorizationConnectionId], {
          id: accessTokens.authorizationConnectionId,
          label: accessTokens.name,
        })
        .from(accessTokens)
        .where(eligibleGrant(owner(principal)))
        .orderBy(accessTokens.authorizationConnectionId, accessTokens.id);
    },
    async registerRoutine(
      principal: Principal,
      raw: unknown,
      requestId: string = crypto.randomUUID(),
    ) {
      const userId = owner(principal);
      const input = inputSchema.parse(raw);
      return db.transaction(async (tx) => {
        await lockTextingOwner(tx, userId);
        const [grant] = await tx
          .select({ id: accessTokens.id })
          .from(accessTokens)
          .where(
            and(
              eligibleGrant(userId),
              eq(accessTokens.authorizationConnectionId, input.connectionId),
            ),
          )
          .limit(1)
          .for("share");
        if (!grant)
          throw new AppError(
            "forbidden",
            "Connect Claude with texting read, write, and execute access.",
          );
        await ensureAgentAccount(tx, { principal, requestId }, input.connectionId, "claude", now());
        const [existing] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              eq(automationHostSchedules.userId, userId),
              eq(automationHostSchedules.authorizationConnectionId, input.connectionId),
              sql`${automationHostSchedules.schedule}->'effectiveScopes' @> ${JSON.stringify(textingAgentScopes)}::jsonb`,
              sql`jsonb_array_length(${automationHostSchedules.schedule}->'effectiveScopes') = ${textingAgentScopes.length}`,
              sql`${automationHostSchedules.schedule}->>'hostAutomationId' = ${input.triggerId}`,
              sql`${automationHostSchedules.schedule}->>'state' = 'active'`,
            ),
          )
          .for("update");
        if (
          existing?.encryptedFireCredentials &&
          decryptJson<{ token: string }>(existing.encryptedFireCredentials, encryptionKey).token ===
            input.token
        )
          return { id: existing.id };
        const time = now(),
          id = existing?.id ?? crypto.randomUUID();
        const schedule = automationHostScheduleSchema.parse({
          id,
          tenantAuthorizationConnectionId: input.connectionId,
          label: "nohmi replies",
          hostSurface: "claude_code_routine",
          hostAutomationId: input.triggerId,
          effectiveScopes: [...textingAgentScopes],
          state: "active",
          trigger: { type: "event", expectedMaximumLatencyMinutes: 5 },
          version: (existing?.schedule.version ?? 0) + 1,
          lastObservedAt: null,
          nextExpectedAt: null,
          createdAt: existing?.schedule.createdAt ?? time.toISOString(),
          updatedAt: time.toISOString(),
        });
        const encryptedFireCredentials = encryptJson({ token: input.token }, encryptionKey);
        if (existing)
          await tx
            .update(automationHostSchedules)
            .set({ schedule, encryptedFireCredentials, updatedAt: time })
            .where(eq(automationHostSchedules.id, id));
        else
          await tx.insert(automationHostSchedules).values({
            id,
            userId,
            authorizationConnectionId: input.connectionId,
            schedule,
            encryptedFireCredentials,
          });
        await tx.insert(auditEvents).values(
          auditValues({
            action: "texting.agent.register",
            entityType: "texting_agent_routine",
            entityId: id,
            principal,
            requestId,
            before: null,
            after: { connectionId: input.connectionId, version: schedule.version },
          }),
        );
        return { id };
      });
    },
  };
}
