import {
  accessTokens,
  agentAccountConnections,
  agentAccounts,
  auditEvents,
  automationHostSchedules,
  type Database,
  oauthClients,
  oauthRefreshTokens,
} from "@personal-os/database";
import {
  type AccessScope,
  type AgentAccessChoice,
  agentAccessArea,
  agentAccessLevels,
  automationHostOwner,
  type ConnectedApp,
  changedAccessScopes,
  generatedAgentName,
  type WorkspaceAgentKey,
} from "@personal-os/domain";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { serializeAgentAccount } from "../agents/account-service.js";
import { activeHostConnectionGrant } from "../agents/automation-host-grant.js";
import { auditValues } from "../audit.js";
import { endComputerAccess } from "../computers/access.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { requireCredentialIssuance } from "./account-entitlements.js";
import { lockOAuthGrant } from "./oauth-grant-lock.js";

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

const human = (principal: Principal) => {
  if (principal.actorType !== "user" || principal.actorId !== principal.userId)
    throw new AppError("forbidden", "Only you can change what an app may do.");
};
/** The texting connector works only with its exact scope set. */
const textingConnector = (audience: string | null) => audience?.endsWith("/mcp/texting") ?? false;
const newest = (dates: (Date | null)[]) =>
  dates.reduce((last, date) => (date && (!last || date > last) ? date : last), null);
/** A sign-in that ended longer ago than this is history, not something to reconnect. */
const lapsedMs = 30 * 24 * 60 * 60_000;
const disconnected = "agent_connection.disconnected";

export function createConnectionAccessService({ db, now }: { db: Database; now: () => Date }) {
  return {
    /** Every live app and key, and those that ran agents until their sign-in ended by itself. */
    async list(principal: Principal): Promise<ConnectedApp[]> {
      human(principal);
      const { userId } = principal;
      const [tokens, schedules, accounts, endings] = await Promise.all([
        db
          .select({
            connectionId: accessTokens.authorizationConnectionId,
            clientId: accessTokens.clientId,
            audience: accessTokens.audience,
            name: accessTokens.name,
            scopes: accessTokens.scopes,
            createdAt: accessTokens.createdAt,
            lastUsedAt: accessTokens.lastUsedAt,
            expiresAt: accessTokens.expiresAt,
            clientName: oauthClients.name,
            redirectUris: oauthClients.redirectUris,
            live: sql<boolean>`coalesce(${activeHostConnectionGrant(now())}, false)`,
          })
          .from(accessTokens)
          .leftJoin(oauthClients, eq(oauthClients.id, accessTokens.clientId))
          .where(eq(accessTokens.userId, userId))
          .orderBy(desc(accessTokens.createdAt), accessTokens.id),
        db
          .select({
            connectionId: automationHostSchedules.authorizationConnectionId,
            schedule: automationHostSchedules.schedule,
          })
          .from(automationHostSchedules)
          .where(eq(automationHostSchedules.userId, userId)),
        db
          .select({
            connectionId: agentAccountConnections.authorizationConnectionId,
            account: agentAccounts,
          })
          .from(agentAccountConnections)
          .innerJoin(
            agentAccounts,
            and(
              eq(agentAccounts.id, agentAccountConnections.agentAccountId),
              eq(agentAccounts.userId, agentAccountConnections.userId),
            ),
          )
          .where(eq(agentAccountConnections.userId, userId)),
        db
          .select({ connectionId: auditEvents.entityId, at: auditEvents.createdAt })
          .from(auditEvents)
          .where(and(eq(auditEvents.userId, userId), eq(auditEvents.action, disconnected))),
      ]);
      const agents = new Map<string, Set<WorkspaceAgentKey>>();
      for (const { connectionId, schedule } of schedules) {
        const agent = automationHostOwner(schedule);
        if (!agent || agent === "texting") continue;
        if (!["active", "paused", "setup_pending"].includes(schedule.state)) continue;
        agents.set(connectionId, (agents.get(connectionId) ?? new Set()).add(agent));
      }
      const accountOf = new Map(accounts.map((row) => [row.connectionId, row.account]));
      const byConnection = new Map<string, typeof tokens>();
      for (const token of tokens) {
        const issued = byConnection.get(token.connectionId);
        if (issued) issued.push(token);
        else byConnection.set(token.connectionId, [token]);
      }
      const apps = [...byConnection].flatMap(([id, issued]): ConnectedApp[] => {
        const live = issued.find((token) => token.live);
        const token = live ?? issued[0];
        if (!token) return [];
        const runs = [...(agents.get(id) ?? [])];
        const lastUsedAt = newest(issued.map((row) => row.lastUsedAt));
        if (!live) {
          const ended = endings.some((row) => row.connectionId === id && row.at >= token.createdAt);
          const recent = (lastUsedAt ?? token.createdAt).getTime() > now().getTime() - lapsedMs;
          if (ended || !recent || !runs.length || !token.clientId) return [];
        }
        const account = accountOf.get(id);
        const [uri] = token.redirectUris ?? [];
        return [
          {
            id,
            kind: token.clientId ? "app" : "key",
            name:
              (account && account.displayName !== generatedAgentName(account.id)
                ? account.displayName
                : null) ||
              token.clientName ||
              token.name,
            returnsTo: uri ? new URL(uri).host : null,
            account: account ? serializeAgentAccount(account) : null,
            access: agentAccessLevels(token.scopes),
            actsAlone: [
              ...new Set(
                token.scopes.filter((scope) => scope.endsWith(":execute")).map(agentAccessArea),
              ),
            ],
            allOrNothing: textingConnector(token.audience),
            live: !!live,
            connectedAt: (issued.at(-1) ?? token).createdAt.toISOString(),
            lastUsedAt: lastUsedAt?.toISOString() ?? null,
            expiresAt: token.clientId ? null : (token.expiresAt?.toISOString() ?? null),
            agents: runs,
          },
        ];
      });
      // An agent that already runs somewhere else is not waiting for its old app to come back.
      const covered = new Set(apps.flatMap((app) => (app.live ? app.agents : [])));
      return apps
        .filter((app) => app.live || app.agents.some((agent) => !covered.has(agent)))
        .sort((a, b) =>
          (b.lastUsedAt ?? b.connectedAt).localeCompare(a.lastUsedAt ?? a.connectedAt),
        );
    },
    /** Signs one connection out for good. The person can connect the app again at any time. */
    async disconnect(principal: Principal, connectionId: string, requestId: string) {
      human(principal);
      const { userId } = principal;
      await db.transaction(async (tx) => {
        await lockConnectionGrants(tx, userId, connectionId);
        const [known] = await tx
          .select({ scopes: accessTokens.scopes })
          .from(accessTokens)
          .where(ofConnection(userId, connectionId))
          .orderBy(desc(accessTokens.createdAt))
          .limit(1);
        if (!known) throw new AppError("not_found", "This app is no longer connected.");
        await retireConnection(tx, userId, connectionId, now());
        await endComputerAccess(tx, [connectionId], now());
        // Also recorded for one that had already lapsed: the person is done with it.
        await tx.insert(auditEvents).values({
          ...auditValues({
            principal,
            requestId,
            action: disconnected,
            entityType: "agent_connection",
            entityId: connectionId,
            before: agentAccessLevels(known.scopes),
            after: null,
          }),
          createdAt: now(),
        });
      });
    },
    /** The person raises or lowers what a connected app may do. It applies to its next request. */
    async change(
      principal: Principal,
      connectionId: string,
      choice: AgentAccessChoice,
      requestId: string,
    ) {
      human(principal);
      const { userId } = principal;
      return db.transaction(async (tx) => {
        await lockConnectionGrants(tx, userId, connectionId);
        const requireGrantedScopes = await requireCredentialIssuance(tx, userId);
        const tokens = await tx
          .select({
            id: accessTokens.id,
            scopes: accessTokens.scopes,
            audience: accessTokens.audience,
          })
          .from(accessTokens)
          .where(and(ofConnection(userId, connectionId), activeHostConnectionGrant(now())))
          .orderBy(desc(accessTokens.createdAt), accessTokens.id)
          .for("update");
        const before = tokens[0]?.scopes;
        if (!before) throw new AppError("not_found", "This app is no longer connected.");
        if (textingConnector(tokens[0]?.audience ?? null))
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
