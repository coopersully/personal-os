import { type Database, sessions, users } from "@personal-os/database";
import {
  type AccessScope,
  type AccountEntitlements,
  accountEntitlementsSchema,
  type CredentialPermissions,
  hasFullAccess,
  workspaceScopes,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

type AuthorityRow = Pick<
  typeof users.$inferSelect,
  "id" | "workspaceGrants" | "entitlementRevision"
>;
export type AuthenticatedPrincipal = Principal & {
  entitlements: AccountEntitlements;
  /** The credential was granted more than the account can open today, as after a downgrade. */
  narrowed?: true;
};

export function accountEntitlements(row: AuthorityRow): AccountEntitlements {
  const result = accountEntitlementsSchema.safeParse({
    userId: row.id,
    revision: row.entitlementRevision,
    workspaces: row.workspaceGrants,
  });
  if (!result.success)
    throw new AppError("internal_error", "Account access could not be verified.");
  return result.data;
}

export const accountEntitlementFields = {
  id: users.id,
  workspaceGrants: users.workspaceGrants,
  entitlementRevision: users.entitlementRevision,
};

function accountProjection(db: Pick<Database, "select">, userId: string) {
  return db.select(accountEntitlementFields).from(users).where(eq(users.id, userId));
}

/** Re-read at dispatch. A deleted account has no authority; never reuse a cached grant. */
export async function getAccountEntitlements(
  db: Pick<Database, "select">,
  userId: string,
): Promise<AccountEntitlements | null> {
  const [row] = await accountProjection(db, userId).limit(1);
  return row ? accountEntitlements(row) : null;
}

/** Use inside the caller's transaction. KEY SHARE alone permits workspace grant changes. */
export async function lockAccountEntitlements(
  tx: Pick<Database, "select">,
  userId: string,
): Promise<AccountEntitlements | null> {
  const [row] = await accountProjection(tx, userId).for("share").limit(1);
  return row ? accountEntitlements(row) : null;
}

export function unrestricted(workspaces: AccountEntitlements["workspaces"]) {
  return hasFullAccess(workspaces);
}

const withinGrants = (grants: AccountEntitlements, scopes: readonly AccessScope[]) =>
  workspaceScopes(scopes, grants.workspaces).length === scopes.length;

export function listedCredentialPermissions(
  grants: AccountEntitlements | null,
  scopes: AccessScope[],
  kind: "active_personal" | "inactive_personal" | "oauth",
): CredentialPermissions {
  if (grants && withinGrants(grants, scopes)) return { scopes };
  // A credential granted more than the account can open now keeps only the reviewed steps read,
  // and MCP needs a context request it cannot make, so only a live personal token can use it.
  const canReadSteps =
    kind === "active_personal" &&
    grants?.workspaces.includes("finances") &&
    scopes.includes("finances:read");
  return {
    scopes: [],
    limitedAccess: {
      grantedScopes: scopes,
      available: canReadSteps ? "finance_upkeep_read" : "none",
    },
  };
}

/** Locks the account's grants, then returns the check every newly issued scope set must pass. */
export async function requireCredentialIssuance(
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  userId: string,
  sessionId?: string,
) {
  const grants = await lockAccountEntitlements(tx, userId);
  // A password reset can end this session while its request is still arriving.
  if (sessionId) {
    const [session] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
      .limit(1);
    if (!session) throw new AppError("unauthorized", "The session is invalid or expired.");
  }
  if (!grants?.workspaces.length)
    throw new AppError("forbidden", "New credentials are unavailable for this account.");
  return (scopes: readonly AccessScope[]) => {
    if (!withinGrants(grants, scopes))
      throw new AppError("forbidden", "This account cannot grant access to those workspaces.");
  };
}

export function entitledPrincipal(principal: Principal, row: AuthorityRow): AuthenticatedPrincipal {
  const entitlements = accountEntitlements(row);
  if (principal.userId !== entitlements.userId)
    throw new AppError("forbidden", "The account does not match this credential.");
  if (unrestricted(entitlements.workspaces)) return { ...principal, entitlements };

  // A person's session, and a credential issued inside these grants, keep their exact scopes.
  if (principal.actorType === "user" || withinGrants(entitlements, [...principal.scopes]))
    return {
      ...principal,
      entitlements,
      scopes: new Set(workspaceScopes(principal.scopes, entitlements.workspaces)),
    };

  // Cross-workspace scopes need a separately filtered projection. Narrowing an exact host
  // grant can also remove host-specific write restrictions, so retain only agent reads.
  const scopes = new Set<AccessScope>();
  for (const scope of principal.scopes) {
    if (!scope.endsWith(":read")) continue;
    if (entitlements.workspaces.some((workspace) => scope.startsWith(`${workspace}:`)))
      scopes.add(scope);
  }
  return { ...principal, entitlements, narrowed: true, scopes };
}

/** The person's own account, whichever workspaces it can open. */
const accountRoutes: readonly [method: string, path: RegExp][] = [
  ["GET", /^\/v1\/(?:me|sessions|access-tokens|oauth\/clients|oauth\/approval)$/],
  ["PATCH", /^\/v1\/(?:me|setup)$/],
  [
    "POST",
    /^\/v1\/(?:access-tokens|me\/delete|oauth\/approval|auth\/logout|auth\/email-verification(?:\/code)?)$/,
  ],
  ["DELETE", /^\/v1\/(?:sessions|access-tokens|oauth\/clients)\/[^/]+$/],
];

/**
 * Everything a Finances account uses. Each handler still checks its own scope, and the principal
 * holds only `finances:*`, so the Mail lookups inside Finances stay closed. The assistant and
 * decision routes filter by those scopes; a path that does not must never be added here.
 */
const financeRoutes: readonly RegExp[] = [
  /^\/v1\/finances(?:\/|$)/,
  /^\/v1\/automation-hosts(?:\/|$)/,
  /^\/v1\/agent-accounts(?:\/|$)/,
  /^\/v1\/workspaces\/finances\/(?:search|settings)$/,
  /^\/v1\/assistant\/(?:context|connection-guide|execution-policy|setup-plan|setup-status|work-items)$/,
  /^\/v1\/assistant\/profiles\/finances$/,
  /^\/v1\/assistant\/attention(?:\/finances\/[^/]+)?$/,
  /^\/v1\/decisions\/(?:deferred|open)$/,
];
/** Finance alerts on the person's own iPhone; Today and Mail alerts are never queued for them. */
const devicePath = /^\/v1\/native-push\/(?:(?:devices|events|alerts)\/[^/]+|alerts|badge)$/;

/** Icons and colors a person picks. The service returns and changes only kinds in their scopes. */
const lookPath = /^\/v1\/appearances(?:\/|$)/;

/** The person's agents. The route returns only those of the workspaces the account can open. */
const agentOverviewPath = /^\/v1\/agents\/overview$/;

/** Broken connections. The read returns only those of the workspaces the account can open. */
const problemsPath = /^\/v1\/connection-problems$/;

/** Only reviewed, single-workspace paths can run for a restricted account. */
export function requireEntitledRoute(
  principal: AuthenticatedPrincipal,
  method: string,
  path: string,
) {
  if (unrestricted(principal.entitlements.workspaces)) return;
  const human = principal.actorType === "user";
  if (human && accountRoutes.some(([verb, route]) => verb === method && route.test(path))) return;
  if (principal.entitlements.workspaces.includes("finances")) {
    if (principal.narrowed) {
      if (
        method === "GET" &&
        path === "/v1/finances/agent-steps" &&
        principal.scopes.has("finances:read")
      )
        return;
    } else if (financeRoutes.some((route) => route.test(path))) return;
    else if (
      human &&
      [devicePath, lookPath, agentOverviewPath, problemsPath].some((route) => route.test(path))
    )
      return;
  }
  throw new AppError("forbidden", "This operation is unavailable for this account.");
}
