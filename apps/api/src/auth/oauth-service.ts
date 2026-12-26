import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  accessTokens,
  type Database,
  oauthAccessTokenRotations,
  oauthAuthorizationCodes,
  oauthClients,
  oauthRefreshTokens,
  users,
} from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { endComputerAccess } from "../computers/access.js";
import { AppError } from "../errors.js";
import { generateToken, hashToken } from "../security.js";
import {
  accountEntitlementFields,
  accountEntitlements,
  listedCredentialPermissions,
  requireCredentialIssuance,
} from "./account-entitlements.js";
import { lockConnectionGrants, retireConnection } from "./connection-access-service.js";
import {
  type OAuthActorIdentity,
  oauthActorIdentitySelection,
  oauthScopeSubset,
} from "./oauth-actor-lineage.js";
import { lockOAuthGrant } from "./oauth-grant-lock.js";

const allScopes = new Set<AccessScope>([
  "knowledge:read",
  "knowledge:write",
  "audit:read",
  "today:read",
  "today:delegate",
  "today:publish",
  "automations:read",
  "bookmarks:read",
  "calendar:read",
  "calendar:write",
  "calendar:execute",
  "mail:read",
  "mail:write",
  "mail:execute",
  "goals:read",
  "goals:write",
  "notes:read",
  "notes:write",
  "finances:read",
  "finances:write",
  "finances:execute",
  "finances:maintain",
  "reminders:read",
  "reminders:write",
  "storage:read",
  "storage:write",
  "texting:read",
  "texting:write",
  "texting:execute",
  "tasks:read",
  "tasks:write",
  "tasks:execute",
]);
/** Memory is on by default (spec §5.11); maintenance and execution stay explicit. */
const defaultScopes = new Set<AccessScope>(
  [...allScopes].filter(
    (scope) =>
      scope !== "today:delegate" &&
      scope !== "today:publish" &&
      scope !== "today:read" &&
      scope !== "finances:maintain" &&
      !scope.endsWith(":execute"),
  ),
);

/**
 * A client that renews twice at once presents a token moments after replacing it. After this long,
 * a replaced token whose successor is in use means two parties hold the same login.
 */
const renewalOverlapMs = 60_000;

/** How many renewals in a row may go missing before the person has to sign in again. */
const maxUndeliveredRenewals = 8;

export function createOAuthService(options: {
  db: Database;
  now: () => Date;
  /** Called after a sign-in ended because its replaced refresh token came back late. */
  onConnectionEnded?: () => void;
  resource: string;
  supportedScopes?: readonly AccessScope[];
  tokenName?: string;
}) {
  const { db, now, resource } = options;
  const allowedScopes = options.supportedScopes ? new Set(options.supportedScopes) : allScopes;
  const fallbackScopes = options.supportedScopes ?? defaultScopes;
  const getAuthorizationClient = async (clientId: string, redirectUri: string) => {
    const [client] = await db
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.id, clientId))
      .limit(1);
    if (!client?.redirectUris.includes(redirectUri))
      throw new AppError("invalid_request", "The redirect URI is not registered for this client.");
    return { id: client.id, name: client.name };
  };
  const issue = async (
    userId: string,
    clientId: string,
    scopes: AccessScope[],
    authorizationConnectionId: string | undefined,
    executor: Pick<Database, "insert">,
    predecessor?: OAuthActorIdentity,
  ) => {
    // Only this private issuer can append an edge. Its successor identity is
    // the ID returned by its own fresh INSERT, never a caller-supplied target.
    if (
      predecessor &&
      (predecessor.userId !== userId ||
        predecessor.clientId !== clientId ||
        predecessor.audience !== resource ||
        predecessor.authorizationConnectionId !== authorizationConnectionId ||
        !oauthScopeSubset(scopes, predecessor.scopes))
    )
      throw new AppError("internal_error", "OAuth predecessor does not match canonical issuance.");
    const token = generateToken("mcp");
    const refreshToken = generateToken("mcp_refresh");
    const expiresAt = new Date(now().getTime() + 60 * 60_000);
    const refreshExpiresAt = new Date(now().getTime() + 30 * 86_400_000);
    const [access] = await executor
      .insert(accessTokens)
      .values({
        audience: resource,
        ...(authorizationConnectionId ? { authorizationConnectionId } : {}),
        clientId,
        expiresAt,
        name: options.tokenName ?? `MCP OAuth (${clientId})`,
        scopes,
        tokenHash: hashToken(token),
        userId,
      })
      .returning({ id: accessTokens.id });
    if (!access) throw new AppError("internal_error", "Could not issue OAuth access token.");
    await executor.insert(oauthRefreshTokens).values({
      accessTokenId: access.id,
      clientId,
      expiresAt: refreshExpiresAt,
      tokenHash: hashToken(refreshToken),
      userId,
    });
    if (predecessor) {
      if (access.id === predecessor.id)
        throw new AppError("internal_error", "OAuth successor must be newly issued.");
      await executor.insert(oauthAccessTokenRotations).values({
        userId,
        fromAccessTokenId: predecessor.id,
        toAccessTokenId: access.id,
        clientId,
        audience: resource,
        authorizationConnectionId: predecessor.authorizationConnectionId,
        predecessorScopes: predecessor.scopes,
        successorScopes: scopes,
        rotatedAt: now(),
      });
    }
    return {
      accessTokenId: access.id,
      response: {
        access_token: token,
        expires_in: 3600,
        refresh_token: refreshToken,
        scope: scopes.join(" "),
        token_type: "Bearer",
      },
    };
  };
  /**
   * Follow rotations from a retired refresh token to the newest one and retire that. Runs behind the
   * grant lock. Fails once any renewal along the way was used or revoked, because then the client
   * did receive it and the presented token is a replay, answered with null. Each token row stays share-locked until the
   * new pair commits, so a use or revocation either is seen here or waits for it.
   */
  const retireUndeliveredRenewal = async (
    transaction: Pick<Database, "select" | "update">,
    presented: { accessTokenId: string; clientId: string; userId: string },
  ): Promise<string | null> => {
    const [origin] = await transaction
      .select({ revokedAt: accessTokens.revokedAt })
      .from(accessTokens)
      .where(eq(accessTokens.id, presented.accessTokenId))
      .for("share")
      .limit(1);
    if (!origin || origin.revokedAt) return null;
    let accessTokenId = presented.accessTokenId;
    for (let attempt = 0; attempt < maxUndeliveredRenewals; attempt++) {
      const [renewal] = await transaction
        .select({
          accessTokenId: accessTokens.id,
          lastUsedAt: accessTokens.lastUsedAt,
          refreshId: oauthRefreshTokens.id,
          replacedAt: oauthRefreshTokens.replacedAt,
          revokedAt: accessTokens.revokedAt,
        })
        .from(oauthAccessTokenRotations)
        .innerJoin(accessTokens, eq(accessTokens.id, oauthAccessTokenRotations.toAccessTokenId))
        .innerJoin(oauthRefreshTokens, eq(oauthRefreshTokens.accessTokenId, accessTokens.id))
        .where(
          and(
            eq(oauthAccessTokenRotations.fromAccessTokenId, accessTokenId),
            eq(oauthAccessTokenRotations.userId, presented.userId),
            eq(oauthAccessTokenRotations.clientId, presented.clientId),
            eq(oauthAccessTokenRotations.audience, resource),
          ),
        )
        .for("share", { of: accessTokens })
        .limit(1);
      if (!renewal || renewal.lastUsedAt || renewal.revokedAt) return null;
      accessTokenId = renewal.accessTokenId;
      if (renewal.replacedAt) continue;
      await transaction
        .update(oauthRefreshTokens)
        .set({ replacedAt: now() })
        .where(eq(oauthRefreshTokens.id, renewal.refreshId));
      return accessTokenId;
    }
    return null;
  };
  /** Ends a connection because someone else may hold it, and what it could do on computers with it. */
  const endSignIn = async (
    transaction: Pick<Database, "delete" | "update">,
    userId: string,
    connectionId: string,
  ) => {
    const ended = await retireConnection(transaction, userId, connectionId, now());
    if (ended) await endComputerAccess(transaction, [connectionId], now());
    return ended;
  };
  /**
   * Ends the sign-in a token belongs to, and no other connection of the same app. A token that
   * already ended says nothing about the sign-in that may have replaced it on the same connection.
   */
  const endConnection = async (
    transaction: Pick<Database, "delete" | "select" | "update">,
    presented: { accessTokenId: string; userId: string },
  ) => {
    const [origin] = await transaction
      .select({
        connectionId: accessTokens.authorizationConnectionId,
        revokedAt: accessTokens.revokedAt,
      })
      .from(accessTokens)
      .where(eq(accessTokens.id, presented.accessTokenId))
      .limit(1);
    if (!origin || origin.revokedAt) return false;
    return endSignIn(transaction, presented.userId, origin.connectionId);
  };
  return {
    getAuthorizationClient,
    async listAuthorizedClients(userId: string, resources: readonly string[] = [resource]) {
      const records = await db
        .select({
          client: {
            id: oauthClients.id,
            name: oauthClients.name,
            redirectUris: oauthClients.redirectUris,
          },
          refresh: {
            expiresAt: oauthRefreshTokens.expiresAt,
            replacedAt: oauthRefreshTokens.replacedAt,
          },
          token: { lastUsedAt: accessTokens.lastUsedAt, scopes: accessTokens.scopes },
          account: accountEntitlementFields,
        })
        .from(oauthRefreshTokens)
        .innerJoin(
          accessTokens,
          and(
            eq(oauthRefreshTokens.accessTokenId, accessTokens.id),
            eq(oauthRefreshTokens.userId, accessTokens.userId),
            eq(oauthRefreshTokens.clientId, accessTokens.clientId),
          ),
        )
        .innerJoin(oauthClients, eq(accessTokens.clientId, oauthClients.id))
        .innerJoin(users, eq(users.id, accessTokens.userId))
        .where(
          and(
            eq(oauthRefreshTokens.userId, userId),
            inArray(accessTokens.audience, [...resources]),
            isNull(accessTokens.revokedAt),
            isNull(oauthRefreshTokens.replacedAt),
            gt(oauthRefreshTokens.expiresAt, now()),
          ),
        );
      const activeRecords = records.filter(
        (record) => record.refresh.replacedAt === null && record.refresh.expiresAt > now(),
      );
      activeRecords.sort(
        (left, right) =>
          (right.token.lastUsedAt?.getTime() ?? 0) - (left.token.lastUsedAt?.getTime() ?? 0) ||
          right.refresh.expiresAt.getTime() - left.refresh.expiresAt.getTime(),
      );
      const clients = new Map<
        string,
        {
          id: string;
          lastUsedAt: string | null;
          name: string;
          redirectUris: string[];
          scopes: AccessScope[];
        }
      >();
      for (const { client, token } of activeRecords) {
        const existing = clients.get(client.id);
        if (existing) {
          existing.scopes = [...new Set([...existing.scopes, ...token.scopes])];
          continue;
        }
        clients.set(client.id, {
          id: client.id,
          lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
          name: client.name,
          redirectUris: client.redirectUris,
          scopes: token.scopes,
        });
      }
      if (!activeRecords[0]) return [];
      const grants = accountEntitlements(activeRecords[0].account);
      return [...clients.values()].map((client) => ({
        ...client,
        ...listedCredentialPermissions(grants, client.scopes, "oauth"),
      }));
    },
    async revokeAuthorizedClient(userId: string, clientId: string) {
      await db.transaction(async (transaction) => {
        await lockOAuthGrant(transaction, userId, clientId, resource);
        // Full audience set is stable behind the same gate as both issue callers.
        await transaction
          .select({ id: accessTokens.id })
          .from(accessTokens)
          .where(
            and(
              eq(accessTokens.userId, userId),
              eq(accessTokens.clientId, clientId),
              eq(accessTokens.audience, resource),
            ),
          )
          .orderBy(asc(accessTokens.id))
          .for("update");
        const current = now();
        const ended = await transaction
          .update(accessTokens)
          .set({ revokedAt: current })
          .where(
            and(
              eq(accessTokens.userId, userId),
              eq(accessTokens.clientId, clientId),
              eq(accessTokens.audience, resource),
              isNull(accessTokens.revokedAt),
            ),
          )
          .returning({ connectionId: accessTokens.authorizationConnectionId });
        await endComputerAccess(
          transaction,
          [...new Set(ended.map(({ connectionId }) => connectionId))],
          current,
        );
        // Audience-specific grant key must never retire another resource's refresh.
        await transaction
          .update(oauthRefreshTokens)
          .set({ replacedAt: current })
          .where(
            and(
              eq(oauthRefreshTokens.userId, userId),
              eq(oauthRefreshTokens.clientId, clientId),
              isNull(oauthRefreshTokens.replacedAt),
              sql`EXISTS (SELECT 1 FROM ${accessTokens} WHERE ${accessTokens.id}=${oauthRefreshTokens.accessTokenId} AND ${accessTokens.userId}=${oauthRefreshTokens.userId} AND ${accessTokens.clientId}=${oauthRefreshTokens.clientId} AND ${accessTokens.audience}=${resource})`,
            ),
          );
      });
    },
    async registerClient(name: string, redirectUris: string[]) {
      for (const uri of redirectUris) validateRedirectUri(uri);
      const id = `mcp_client_${randomBytes(18).toString("base64url")}`;
      await db.insert(oauthClients).values({ id, name, redirectUris });
      return { client_id: id, client_name: name, redirect_uris: redirectUris };
    },
    async authorize(input: {
      clientId: string;
      codeChallenge: string;
      redirectUri: string;
      /** The app's earlier connection, which the new sign-in replaces and carries on. */
      sameAs?: string | undefined;
      scopes: AccessScope[];
      sessionId?: string | undefined;
      userId: string;
    }) {
      if (input.scopes.some((scope) => !allowedScopes.has(scope)))
        throw new AppError("invalid_request", "One or more requested scopes are not supported.");
      await getAuthorizationClient(input.clientId, input.redirectUri);
      return db.transaction(async (transaction) => {
        (await requireCredentialIssuance(transaction, input.userId, input.sessionId))(input.scopes);
        const code = generateToken("oauth_code");
        await transaction.insert(oauthAuthorizationCodes).values({
          authorizationConnectionId: input.sameAs ?? randomUUID(),
          clientId: input.clientId,
          codeChallenge: input.codeChallenge,
          codeHash: hashToken(code),
          expiresAt: new Date(now().getTime() + 5 * 60_000),
          redirectUri: input.redirectUri,
          resource,
          scopes: input.scopes,
          userId: input.userId,
        });
        return code;
      });
    },
    async exchangeCode(input: {
      clientId: string;
      code: string;
      codeVerifier: string;
      redirectUri: string;
      resource: string;
    }) {
      if (input.resource !== resource)
        throw new AppError("unauthorized", "The requested resource is not this MCP server.");
      const current = now();
      const [code] = await db
        .select()
        .from(oauthAuthorizationCodes)
        .where(
          and(
            eq(oauthAuthorizationCodes.codeHash, hashToken(input.code)),
            eq(oauthAuthorizationCodes.clientId, input.clientId),
            eq(oauthAuthorizationCodes.redirectUri, input.redirectUri),
            eq(oauthAuthorizationCodes.resource, resource),
          ),
        )
        .limit(1);
      const connectionId = code?.authorizationConnectionId ?? null;
      if (code?.usedAt && pkceChallenge(input.codeVerifier) === code.codeChallenge) {
        // The same app asking twice at once is refused; much later, someone else holds its answer.
        if (connectionId && current.getTime() - code.usedAt.getTime() > renewalOverlapMs) {
          const ended = await db.transaction(async (transaction) => {
            await lockConnectionGrants(transaction, code.userId, connectionId);
            // A later sign-in may carry on this connection. Only the newest one's answer counts.
            const [newest] = await transaction
              .select({ id: oauthAuthorizationCodes.id })
              .from(oauthAuthorizationCodes)
              .where(
                and(
                  eq(oauthAuthorizationCodes.userId, code.userId),
                  eq(oauthAuthorizationCodes.authorizationConnectionId, connectionId),
                  isNotNull(oauthAuthorizationCodes.usedAt),
                ),
              )
              .orderBy(desc(oauthAuthorizationCodes.usedAt))
              .limit(1);
            if (newest?.id !== code.id) return false;
            return endSignIn(transaction, code.userId, connectionId);
          });
          if (ended) options.onConnectionEnded?.();
        }
        throw new AppError("unauthorized", "The authorization code has already been used.");
      }
      if (
        !code ||
        code.usedAt ||
        code.expiresAt <= current ||
        pkceChallenge(input.codeVerifier) !== code.codeChallenge
      )
        throw new AppError("unauthorized", "The authorization code is invalid or expired.");
      return db.transaction(async (transaction) => {
        await lockConnectionGrants(transaction, code.userId, connectionId, [
          { clientId: code.clientId, resource },
        ]);
        (await requireCredentialIssuance(transaction, code.userId))(code.scopes);
        const [used] = await transaction
          .update(oauthAuthorizationCodes)
          .set({ usedAt: now() })
          .where(
            and(
              eq(oauthAuthorizationCodes.id, code.id),
              isNull(oauthAuthorizationCodes.usedAt),
              gt(oauthAuthorizationCodes.expiresAt, now()),
            ),
          )
          .returning({ id: oauthAuthorizationCodes.id });
        if (!used)
          throw new AppError("unauthorized", "The authorization code is invalid or expired.");
        // Code-row UPDATE may itself wait. Recheck at the actual issuance decision.
        if (code.expiresAt <= now())
          throw new AppError("unauthorized", "The authorization code is invalid or expired.");
        // One agent has one sign-in, so the one it replaces ends as the new one starts.
        if (connectionId) await retireConnection(transaction, code.userId, connectionId, now());
        return (
          await issue(
            code.userId,
            code.clientId,
            code.scopes,
            connectionId ?? undefined,
            transaction,
          )
        ).response;
      });
    },
    async refresh(input: { clientId: string; refreshToken: string; resource: string }) {
      if (input.resource !== resource)
        throw new AppError("unauthorized", "The requested resource is not this MCP server.");
      const [record] = await db
        .select()
        .from(oauthRefreshTokens)
        .where(
          and(
            eq(oauthRefreshTokens.tokenHash, hashToken(input.refreshToken)),
            eq(oauthRefreshTokens.clientId, input.clientId),
            sql`EXISTS (SELECT 1 FROM ${accessTokens} WHERE ${accessTokens.id}=${oauthRefreshTokens.accessTokenId} AND ${accessTokens.userId}=${oauthRefreshTokens.userId} AND ${accessTokens.clientId}=${oauthRefreshTokens.clientId} AND ${accessTokens.audience}=${resource})`,
            gt(oauthRefreshTokens.expiresAt, now()),
          ),
        )
        .limit(1);
      if (!record) throw new AppError("unauthorized", "The refresh token is invalid or expired.");
      const presentedAt = now().getTime();
      let ended = false;
      const renewed = await db.transaction(async (transaction) => {
        await lockOAuthGrant(transaction, record.userId, record.clientId, resource);
        const requireGrantedScopes = await requireCredentialIssuance(transaction, record.userId);
        const [replaced] = await transaction
          .update(oauthRefreshTokens)
          .set({ replacedAt: now() })
          .where(
            and(
              eq(oauthRefreshTokens.id, record.id),
              isNull(oauthRefreshTokens.replacedAt),
              gt(oauthRefreshTokens.expiresAt, now()),
            ),
          )
          .returning({ id: oauthRefreshTokens.id });
        // A client that never received its renewal still holds the token it presented. While
        // nothing issued from that token has been used, renew from the newest one instead.
        const accessTokenId = replaced
          ? record.accessTokenId
          : await retireUndeliveredRenewal(transaction, record);
        if (!accessTokenId) {
          if (record.replacedAt && presentedAt - record.replacedAt.getTime() > renewalOverlapMs)
            ended = await endConnection(transaction, record);
          return null;
        }
        const [access] = await transaction
          .select({ ...oauthActorIdentitySelection, revokedAt: accessTokens.revokedAt })
          .from(accessTokens)
          .where(eq(accessTokens.id, accessTokenId))
          .for("share")
          .limit(1);
        if (
          record.expiresAt <= now() ||
          !access ||
          access.audience !== resource ||
          access.revokedAt ||
          access.userId !== record.userId ||
          access.clientId !== record.clientId
        )
          throw new AppError("unauthorized", "The refresh token is no longer valid.");
        requireGrantedScopes(access.scopes);
        const issued = await issue(
          record.userId,
          record.clientId,
          access.scopes,
          access.authorizationConnectionId,
          transaction,
          access,
        );
        return issued.response;
      });
      // Thrown after the commit, so ending the connection is not rolled back with the refusal.
      if (ended) options.onConnectionEnded?.();
      if (!renewed) throw new AppError("unauthorized", "The refresh token has already been used.");
      return renewed;
    },
    parseScopes(value: string | undefined): AccessScope[] {
      const scopes = value?.split(" ").filter(Boolean) ?? [...fallbackScopes];
      if (!scopes.length || scopes.some((scope) => !allowedScopes.has(scope as AccessScope)))
        throw new AppError("invalid_request", "One or more requested scopes are not supported.");
      // Matches the personal access token rule: memory an agent cannot read, it cannot save.
      if (scopes.includes("knowledge:write") && !scopes.includes("knowledge:read"))
        throw new AppError("invalid_request", "The knowledge:write scope requires knowledge:read.");
      return [...new Set(scopes)] as AccessScope[];
    },
  };
}

function pkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}
function validateRedirectUri(value: string) {
  const url = new URL(value);
  if (
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost")))
  )
    throw new AppError(
      "invalid_request",
      "Redirect URIs must use HTTPS or localhost HTTP and cannot contain a fragment.",
    );
}
