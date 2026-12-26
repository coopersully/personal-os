import { accessTokens, automationHostSchedules, oauthRefreshTokens } from "@personal-os/database";
import {
  type AccessScope,
  automationHostOwner,
  registerWorkspaceAgentHostSchema,
  type WorkspaceAgentKey,
} from "@personal-os/domain";
import { and, gt, isNull, or, sql } from "drizzle-orm";

/** Background host eligibility follows a live connection grant, not only the
 * short-lived bearer. Incoming agent requests still require a valid access token. */
export function activeHostConnectionGrant(now: Date) {
  return and(
    isNull(accessTokens.revokedAt),
    or(
      isNull(accessTokens.expiresAt),
      gt(accessTokens.expiresAt, now),
      sql`EXISTS (
        SELECT 1 FROM ${oauthRefreshTokens}
        WHERE ${oauthRefreshTokens.accessTokenId} = ${accessTokens.id}
          AND ${oauthRefreshTokens.userId} = ${accessTokens.userId}
          AND ${oauthRefreshTokens.clientId} = ${accessTokens.clientId}
          AND ${accessTokens.audience} IS NOT NULL
          AND ${oauthRefreshTokens.replacedAt} IS NULL
          AND ${oauthRefreshTokens.expiresAt} > ${now}
      )`,
    ),
  );
}

export const financeHostSchedule = sql`${automationHostSchedules.schedule}->'effectiveScopes' @> '["finances:maintain"]'::jsonb`;

export function workspaceHostSchedules(config: {
  key: WorkspaceAgentKey;
  scopes: readonly AccessScope[];
}) {
  // Check the configured owner once, then match only the surface/trigger pairs this
  // registration path accepts. Stored JSON is not parsed before a channel claim.
  const routes = registerWorkspaceAgentHostSchema.options.map(({ shape }) => {
    const route = {
      hostSurface: shape.hostSurface.value,
      trigger: { type: shape.trigger.shape.type.value },
    };
    if (automationHostOwner({ ...route, effectiveScopes: config.scopes }) !== config.key) {
      throw new Error("Workspace host configuration does not match the agent registry.");
    }
    return sql`${automationHostSchedules.schedule} @> ${JSON.stringify(route)}::jsonb`;
  });
  // The registry recognizes exact sets. JSONB array equality would miss reordered grants.
  const storedScopes = sql`${automationHostSchedules.schedule}->'effectiveScopes'`;
  const requiredScopes = sql`${JSON.stringify(config.scopes)}::jsonb`;
  return and(
    or(...routes),
    sql`${storedScopes} @> ${requiredScopes}`,
    sql`${storedScopes} <@ ${requiredScopes}`,
  );
}
