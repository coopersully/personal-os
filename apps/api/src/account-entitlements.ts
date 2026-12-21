import { type Database, users } from "@personal-os/database";
import {
  type AccessScope,
  type AccountEntitlements,
  accountEntitlementsSchema,
  accountSetupWorkspaceSchema,
  type CredentialPermissions,
} from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

type AuthorityRow = Pick<
  typeof users.$inferSelect,
  "id" | "workspaceGrants" | "entitlementRevision"
>;
export type AuthenticatedPrincipal = Principal & { entitlements: AccountEntitlements };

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
  return accountSetupWorkspaceSchema.options.every((workspace) => workspaces.includes(workspace));
}

export function listedCredentialPermissions(
  grants: AccountEntitlements | null,
  scopes: AccessScope[],
  kind: "active_personal" | "inactive_personal" | "oauth",
): CredentialPermissions {
  if (grants && unrestricted(grants.workspaces)) return { scopes };
  // MCP requires a context request that restricted accounts cannot make. Only a live
  // personal token can call the reviewed steps endpoint directly.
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

export async function requireCredentialIssuance(
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  userId: string,
) {
  const grants = await lockAccountEntitlements(tx, userId);
  if (!grants || !unrestricted(grants.workspaces))
    throw new AppError("forbidden", "New credentials are unavailable for this account.");
}

export function entitledPrincipal(principal: Principal, row: AuthorityRow): AuthenticatedPrincipal {
  const entitlements = accountEntitlements(row);
  if (principal.userId !== entitlements.userId)
    throw new AppError("forbidden", "The account does not match this credential.");
  if (unrestricted(entitlements.workspaces)) return { ...principal, entitlements };

  // Cross-workspace scopes need a separately filtered projection. Narrowing an exact host
  // grant can also remove host-specific write restrictions, so retain only agent reads.
  const scopes = new Set<AccessScope>();
  for (const scope of principal.scopes) {
    if (principal.actorType === "agent" && !scope.endsWith(":read")) continue;
    if (entitlements.workspaces.some((workspace) => scope.startsWith(`${workspace}:`)))
      scopes.add(scope);
  }
  return { ...principal, entitlements, scopes };
}

/** Only reviewed, single-workspace paths can run for a restricted account. */
export function requireEntitledRoute(
  principal: AuthenticatedPrincipal,
  method: string,
  path: string,
) {
  if (unrestricted(principal.entitlements.workspaces)) return;
  const human = principal.actorType === "user";
  if (
    human &&
    ((method === "GET" &&
      ["/v1/me", "/v1/sessions", "/v1/access-tokens", "/v1/oauth/clients"].includes(path)) ||
      (method === "DELETE" &&
        /^\/v1\/(?:sessions|access-tokens|oauth\/clients)\/[^/]+$/.test(path)) ||
      (method === "PATCH" && path === "/v1/setup") ||
      (method === "POST" && (path === "/v1/auth/logout" || path === "/v1/auth/email-verification")))
  )
    return;
  if (
    path === "/v1/finances/agent-steps" &&
    ((method === "GET" && principal.scopes.has("finances:read")) ||
      (method === "PUT" && human && principal.scopes.has("finances:write")))
  )
    return;
  throw new AppError("forbidden", "This operation is unavailable for this account.");
}
