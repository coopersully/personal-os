import { accessTokens, automationHostSchedules, type Database } from "@personal-os/database";
import { coordinatorHostScopes, holdsCoordinatorScopes } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import type { Principal } from "../types.js";
import { activeHostConnectionGrant, workspaceHostSchedules } from "./automation-host-grant.js";

const coordinatorSchedules = workspaceHostSchedules({
  key: "coordinator",
  scopes: coordinatorHostScopes,
});
const coordinatorGrantScopes = sql`${accessTokens.scopes} @> ${JSON.stringify(coordinatorHostScopes)}::jsonb`;

/** Agent writes must come from their own live registration. Human reads follow its lifetime. */
export async function activeCoordinator(
  db: Pick<Database, "select">,
  principal: Principal,
  now: Date,
  scheduleId?: string,
) {
  const connection = principal.authorizationConnectionId;
  if (principal.actorType === "agent" && (!connection || !holdsCoordinatorScopes(principal.scopes)))
    return false;
  const [host] = await db
    .select({ id: automationHostSchedules.id })
    .from(automationHostSchedules)
    .innerJoin(
      accessTokens,
      and(
        eq(accessTokens.userId, automationHostSchedules.userId),
        eq(
          accessTokens.authorizationConnectionId,
          automationHostSchedules.authorizationConnectionId,
        ),
      ),
    )
    .where(
      and(
        eq(automationHostSchedules.userId, principal.userId),
        scheduleId ? eq(automationHostSchedules.id, scheduleId) : undefined,
        principal.actorType === "agent" ? eq(accessTokens.id, principal.actorId) : undefined,
        principal.actorType === "agent" && connection
          ? eq(automationHostSchedules.authorizationConnectionId, connection)
          : undefined,
        activeHostConnectionGrant(now),
        coordinatorGrantScopes,
        sql`${automationHostSchedules.schedule}->>'state' = 'active'`,
        coordinatorSchedules,
      ),
    )
    .limit(1)
    .for("share");
  return !!host;
}
