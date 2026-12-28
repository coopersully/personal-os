import { type Database, sessions } from "@personal-os/database";
import { getAccountEntitlements } from "../auth/account-entitlements.js";
import type { Principal } from "../types.js";

// Isolated route harnesses supply scopes directly. Give each owner a durable
// session and attach the same grant snapshot as the application's middleware.
export function scheduleSessionFixture(db: Database) {
  const sessionIds = new Map<string, string>();
  return async (principal: Principal) => {
    const { userId } = principal;
    const entitlements = await getAccountEntitlements(db, userId);
    if (!entitlements) return principal;
    let sessionId = sessionIds.get(userId);
    if (!sessionId) {
      sessionId = crypto.randomUUID();
      await db.insert(sessions).values({
        id: sessionId,
        userId,
        tokenHash: crypto.randomUUID(),
        expiresAt: new Date("2099-01-01T00:00:00Z"),
      });
      sessionIds.set(userId, sessionId);
    }
    return { ...principal, sessionId, entitlements };
  };
}
