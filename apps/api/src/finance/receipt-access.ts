import { accessTokens, calendarAccounts, type Database, sessions } from "@personal-os/database";
import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

/** Require current authority on both sides of the Mail lookup. */
export async function receiptAccess(
  db: Database,
  principal: Principal,
  ids: string[],
  now: () => Date,
) {
  const denied = () =>
    new AppError("forbidden", "Active Finance and Mail read access is required.");
  const { actorId, userId, actorType, scopes } = principal;
  if (!scopes.has("finances:read") || !scopes.has("mail:read")) throw denied();
  if (actorType === "user") {
    if (actorId !== userId || !principal.sessionId) throw denied();
    const [session] = await db
      .select({ expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(and(eq(sessions.id, principal.sessionId), eq(sessions.userId, userId)));
    if (!session || session.expiresAt <= now()) throw denied();
  } else {
    const [token] = await db
      .select()
      .from(accessTokens)
      .where(and(eq(accessTokens.id, actorId), eq(accessTokens.userId, userId)));
    if (
      !token ||
      !principal.authorizationConnectionId ||
      token.authorizationConnectionId !== principal.authorizationConnectionId ||
      token.revokedAt ||
      (token.expiresAt && token.expiresAt <= now()) ||
      !token.scopes.includes("finances:read") ||
      !token.scopes.includes("mail:read")
    )
      throw denied();
  }
  if (!ids.length || new Set(ids).size !== ids.length)
    throw new AppError("invalid_request", "Choose one or more distinct Mail accounts.");
  const accounts = await db
    .select({ id: calendarAccounts.id })
    .from(calendarAccounts)
    .where(
      and(
        eq(calendarAccounts.userId, userId),
        eq(calendarAccounts.mailEnabled, true),
        inArray(calendarAccounts.id, ids),
      ),
    );
  return accounts.length === ids.length;
}
