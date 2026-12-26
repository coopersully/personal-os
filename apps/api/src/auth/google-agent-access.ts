import { calendarAccounts, type Database } from "@personal-os/database";
import {
  type AccessScope,
  isScheduledAgentScopeSet,
  type WithheldWorkspace,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

/**
 * Closes the workspaces that hold a connected Google account to an agent, for
 * GOOGLE_AGENT_ACCESS_WITHHELD. Sync and the person's own sessions are untouched.
 *
 * It closes the whole workspace, including iCloud, IMAP and nohmi's own calendar, because every
 * Mail and Calendar read already checks these scopes while no read filters agents by provider.
 */
export async function withholdGoogleWorkspaces<T extends Principal>(
  db: Pick<Database, "select">,
  principal: T,
): Promise<T> {
  if (principal.actorType !== "agent") return principal;
  const accounts = await db
    .select({ calendar: calendarAccounts.calendarEnabled, mail: calendarAccounts.mailEnabled })
    .from(calendarAccounts)
    .where(
      and(eq(calendarAccounts.userId, principal.userId), eq(calendarAccounts.provider, "google")),
    );
  const withheldWorkspaces = (["mail", "calendar"] as const).filter((workspace) =>
    accounts.some((account) => account[workspace]),
  );
  if (!withheldWorkspaces.length) return principal;

  const granted = [...principal.scopes];
  // Activity records carry copies of the events and messages they describe.
  const closed = (scope: AccessScope) =>
    scope === "audit:read" ||
    withheldWorkspaces.some((workspace) => scope.startsWith(`${workspace}:`));
  // A scheduled agent's write limits are recognized by its exact grant. Once that grant is
  // narrowed they no longer apply, so it keeps reads only.
  const scheduled = isScheduledAgentScopeSet(granted);
  const narrowed = granted.some(closed);
  const scopes = new Set(
    granted.filter(
      (scope) => !closed(scope) && !(scheduled && narrowed && !scope.endsWith(":read")),
    ),
  );
  return { ...principal, scopes, withheldWorkspaces, ...(scheduled && { scheduled }) };
}

const workspaceNames: Record<WithheldWorkspace, string> = { calendar: "Calendar", mail: "Mail" };

/** Why this server withholds a scope, or null. Granting access again cannot restore it. */
export function withheldScopeText(principal: Principal, scope: AccessScope): string | null {
  const withheld = principal.withheldWorkspaces ?? [];
  const workspace = withheld.find((entry) => scope.startsWith(`${entry}:`));
  if (!workspace && !(withheld.length && scope === "audit:read")) return null;
  return `${workspace ? workspaceNames[workspace] : "Activity"} is closed to agents on this nohmi because it holds data from Google. The person can still use it in the app. Reconnecting or granting access again will not change this.`;
}

export function missingScope(principal: Principal, scope: AccessScope): AppError {
  const withheld = withheldScopeText(principal, scope);
  return withheld
    ? new AppError("forbidden", withheld, { reason: "google_agent_access_withheld", scope })
    : new AppError("forbidden", `This token requires the ${scope} scope.`);
}
