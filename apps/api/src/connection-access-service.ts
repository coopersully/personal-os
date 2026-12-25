import {
  accessTokens,
  auditEvents,
  type Database,
  oauthClients,
  oauthRefreshTokens,
} from "@personal-os/database";
import {
  type AccessScope,
  type AgentAccessChoice,
  agentAccessArea,
  agentAccessLevels,
  changedAccessScopes,
} from "@personal-os/domain";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { requireCredentialIssuance } from "./account-entitlements.js";
import { auditValues } from "./audit.js";
import { activeHostConnectionGrant } from "./automation-host-grant.js";
import { AppError } from "./errors.js";
import { lockOAuthGrant } from "./oauth-grant-lock.js";
import type { Principal } from "./types.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Grant = { clientId: string; resource: string };

const ofConnection = (userId: string, connectionId: string) =>
  and(eq(accessTokens.userId, userId), eq(accessTokens.authorizationConnectionId, connectionId));

/**
 * Takes the gate of every app sign-in behind a connection, plus `also`, in one fixed order. Issuing
 * and renewing take the same gates, so neither can slip a token past a change made behind them.
 */
export async function lockConnectionGrants(
  tx: Transaction,
  userId: string,
  connectionId: string | null,
  also: Grant[] = [],
) {
  const rows = connectionId
    ? await tx
        .selectDistinct({ clientId: accessTokens.clientId, resource: accessTokens.audience })
        .from(accessTokens)
        .where(ofConnection(userId, connectionId))
    : [];
  const grants = new Map(
    [...also, ...rows].flatMap(({ clientId, resource }) =>
      clientId && resource ? [[JSON.stringify([clientId, resource]), { clientId, resource }]] : [],
    ),
  );
  for (const [, { clientId, resource }] of [...grants].sort(([a], [b]) => (a < b ? -1 : 1)))
    await lockOAuthGrant(tx, userId, clientId, resource);
}

/** Ends every token of one connection and nothing else. True when something was still active. */
export async function retireConnection(
  tx: Pick<Database, "update">,
  userId: string,
  connectionId: string,
  at: Date,
) {
  const ended = await tx
    .update(accessTokens)
    .set({ revokedAt: at })
    .where(and(ofConnection(userId, connectionId), isNull(accessTokens.revokedAt)))
    .returning({ id: accessTokens.id });
  if (!ended.length) return false;
  await tx
    .update(oauthRefreshTokens)
    .set({ replacedAt: at })
    .where(
      and(
        inArray(
          oauthRefreshTokens.accessTokenId,
          ended.map(({ id }) => id),
        ),
        isNull(oauthRefreshTokens.replacedAt),
      ),
    );
  return true;
}

/** Local apps return to a port that changes each time, so their computer counts as one place. */
const placeOf = (uri: string) => {
  const { hostname, host } = new URL(uri);
  return hostname === "localhost" || hostname === "127.0.0.1" ? "local" : host;
};

/**
 * The connection an app had before, when it asks again: the same registration, or the same name
 * returning to the same place. The person confirms it, because two accounts of one app look alike.
 */
export async function findReturningConnection(
  db: Pick<Database, "select">,
  input: { userId: string; clientId: string; redirectUri: string; resources: readonly string[] },
) {
  const [client] = await db
    .select({ name: oauthClients.name })
    .from(oauthClients)
    .where(eq(oauthClients.id, input.clientId))
    .limit(1);
  if (!client) return null;
  const rows = await db
    .select({
      clientId: accessTokens.clientId,
      connectionId: accessTokens.authorizationConnectionId,
      createdAt: accessTokens.createdAt,
      lastUsedAt: accessTokens.lastUsedAt,
      redirectUris: oauthClients.redirectUris,
      scopes: accessTokens.scopes,
    })
    .from(accessTokens)
    .innerJoin(oauthClients, eq(oauthClients.id, accessTokens.clientId))
    .where(
      and(
        eq(accessTokens.userId, input.userId),
        inArray(accessTokens.audience, [...input.resources]),
        eq(oauthClients.name, client.name),
      ),
    )
    .orderBy(desc(accessTokens.createdAt))
    .limit(200);
  const place = placeOf(input.redirectUri);
  const newest = rows.find(
    (row) =>
      row.clientId === input.clientId || row.redirectUris.some((uri) => placeOf(uri) === place),
  );
  if (!newest) return null;
  const lastUsed = Math.max(
    ...rows
      .filter((row) => row.connectionId === newest.connectionId)
      .map((row) => row.lastUsedAt?.getTime() ?? 0),
  );
  return {
    connectionId: newest.connectionId,
    lastUsedAt: lastUsed ? new Date(lastUsed).toISOString() : null,
    scopes: newest.scopes,
  };
}

export function createConnectionAccessService({ db, now }: { db: Database; now: () => Date }) {
  return {
    /** The person raises or lowers what a connected app may do. It applies to its next request. */
    async change(
      principal: Principal,
      connectionId: string,
      choice: AgentAccessChoice,
      requestId: string,
    ) {
      if (principal.actorType !== "user" || principal.actorId !== principal.userId)
        throw new AppError("forbidden", "Only you can change what an app may do.");
      const { userId } = principal;
      return db.transaction(async (tx) => {
        await lockConnectionGrants(tx, userId, connectionId);
        const requireGrantedScopes = await requireCredentialIssuance(tx, userId);
        const tokens = await tx
          .select({ id: accessTokens.id, scopes: accessTokens.scopes })
          .from(accessTokens)
          .where(and(ofConnection(userId, connectionId), activeHostConnectionGrant(now())))
          .orderBy(desc(accessTokens.createdAt), accessTokens.id)
          .for("update");
        const before = tokens[0]?.scopes;
        if (!before) throw new AppError("not_found", "This app is no longer connected.");
        // The texting connector works only with its exact scope set.
        if (before.every((scope) => agentAccessArea(scope) === "texting"))
          throw new AppError("invalid_request", "Texting needs all of its access to work.");
        const after = changedAccessScopes(before, choice);
        if (!after.length)
          throw new AppError("invalid_request", "Leave at least one on, or disconnect the app.");
        const added = after.filter((scope) => !before.includes(scope));
        if (added.length) requireGrantedScopes(added);
        await tx
          .update(accessTokens)
          .set({ scopes: after })
          .where(
            inArray(
              accessTokens.id,
              tokens.map(({ id }) => id),
            ),
          );
        const removed = before.filter((scope) => !after.includes(scope));
        if (added.length || removed.length)
          await tx.insert(auditEvents).values(
            auditValues({
              principal,
              requestId,
              action: "agent_connection.access_changed",
              entityType: "agent_connection",
              entityId: connectionId,
              before: agentAccessLevels(before),
              after: { ...agentAccessLevels(after), added, removed },
            }),
          );
        return { access: agentAccessLevels(after), scopes: after satisfies AccessScope[] };
      });
    },
  };
}
