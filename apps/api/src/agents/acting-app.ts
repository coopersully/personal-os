import { accessTokens, type Database, oauthClients } from "@personal-os/database";
import { and, desc, eq } from "drizzle-orm";
import type { Principal } from "../types.js";

/** What the app behind a request is called, or null when the person made it themselves. */
export async function actingApp(
  executor: Pick<Database, "select">,
  principal: Principal,
): Promise<string | null> {
  if (principal.actorType === "user") return null;
  const [token] = await executor
    .select({ name: accessTokens.name, client: oauthClients.name })
    .from(accessTokens)
    .leftJoin(oauthClients, eq(oauthClients.id, accessTokens.clientId))
    .where(
      and(
        eq(accessTokens.userId, principal.userId),
        eq(
          accessTokens.authorizationConnectionId,
          principal.authorizationConnectionId ?? principal.actorId,
        ),
      ),
    )
    .orderBy(desc(accessTokens.createdAt))
    .limit(1);
  return token ? (token.client ?? token.name) : "An app";
}
