import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  type Database,
} from "@personal-os/database";
import {
  automationHostScheduleSchema,
  textingAgentScopes,
  textingRoutineRegistrationSchema,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { ensureAgentAccount } from "../agents/account-service.js";
import { activeHostConnectionGrant } from "../agents/automation-host-grant.js";
import { auditValues } from "../audit.js";
import { requireCredentialIssuance } from "../auth/account-entitlements.js";
import { lockConnectionGrants } from "../auth/connection-access-service.js";
import { AppError } from "../errors.js";
import { decryptJson, encryptJson } from "../security.js";
import type { Principal } from "../types.js";
import { lockTextingOwner } from "./agent-authority.js";

/** What a person gives any app by setting Texting to Change. */
const textingChange = ["texting:read", "texting:write"];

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
      sql`${accessTokens.scopes} @> ${JSON.stringify(textingChange)}::jsonb`,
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
      const input = textingRoutineRegistrationSchema.parse(raw);
      return db.transaction(async (tx) => {
        await lockConnectionGrants(tx, userId, input.connectionId);
        await lockTextingOwner(tx, userId);
        const requireGrantedScopes = await requireCredentialIssuance(tx, userId);
        const grants = await tx
          .select({ id: accessTokens.id, scopes: accessTokens.scopes })
          .from(accessTokens)
          .where(
            and(
              eligibleGrant(userId),
              eq(accessTokens.authorizationConnectionId, input.connectionId),
            ),
          )
          .for("update");
        if (!grants.length)
          throw new AppError("forbidden", "Set Texting to Change for Claude on the Agents page.");
        // Choosing the app to answer texts is what lets it answer them unattended.
        requireGrantedScopes(textingAgentScopes);
        const widened = grants.filter(({ scopes }) => !scopes.includes("texting:execute"));
        for (const grant of widened)
          await tx
            .update(accessTokens)
            .set({ scopes: [...grant.scopes, "texting:execute"] })
            .where(eq(accessTokens.id, grant.id));
        if (widened.length)
          await tx.insert(auditEvents).values(
            auditValues({
              action: "agent_connection.access_changed",
              entityType: "agent_connection",
              entityId: input.connectionId,
              principal,
              requestId,
              before: null,
              after: { added: ["texting:execute"], removed: [] },
            }),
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
