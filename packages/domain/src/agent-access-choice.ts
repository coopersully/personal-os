import { z } from "zod";
import {
  type AccessScope,
  type AccountSetupWorkspace,
  accessScopeSchema,
  workspaceScopes,
} from "./auth.js";

/** The parts of nohmi a person decides about when an app connects. */
export const agentAccessAreas = [
  "mail",
  "tasks",
  "calendar",
  "finances",
  "notes",
  "storage",
  "memory",
  "today",
  "texting",
] as const;
export type AgentAccessArea = (typeof agentAccessAreas)[number];

export const agentAccessLevelSchema = z.enum(["off", "read", "change"]);
export type AgentAccessLevel = z.infer<typeof agentAccessLevelSchema>;

const areaOfPrefix: Record<string, AgentAccessArea> = {
  mail: "mail",
  tasks: "tasks",
  goals: "tasks",
  reminders: "tasks",
  tracking: "tasks",
  calendar: "calendar",
  finances: "finances",
  notes: "notes",
  storage: "storage",
  knowledge: "memory",
  bookmarks: "memory",
  today: "today",
  automations: "today",
  audit: "today",
  texting: "texting",
};
// Every permission needs an area, or a person could grant one they were never shown.
for (const scope of accessScopeSchema.options)
  if (!areaOfPrefix[scope.split(":")[0] ?? ""]) throw new Error(`No access area for ${scope}`);

export const agentAccessArea = (scope: AccessScope) =>
  areaOfPrefix[scope.split(":")[0] ?? ""] as AgentAccessArea;
const reads = (scope: AccessScope) => scope.endsWith(":read");

export const agentAccessChoiceSchema = z.partialRecord(
  z.enum(agentAccessAreas),
  agentAccessLevelSchema,
);
export type AgentAccessChoice = z.infer<typeof agentAccessChoiceSchema>;

/** The areas an app asked for, each with the levels the person can pick, least first. */
export function agentAccessOptions(requested: readonly AccessScope[]) {
  return agentAccessAreas.flatMap((area) => {
    const scopes = requested.filter((scope) => agentAccessArea(scope) === area);
    if (!scopes.length) return [];
    const levels: AgentAccessLevel[] = ["off"];
    if (scopes.some(reads)) levels.push("read");
    if (!scopes.every(reads)) levels.push("change");
    return [{ area, levels }];
  });
}
export type AgentAccessOption = ReturnType<typeof agentAccessOptions>[number];

/** The requested permissions a choice allows. An area the choice leaves out is off. */
export function chosenAccessScopes(
  requested: readonly AccessScope[],
  choice: AgentAccessChoice,
): AccessScope[] {
  return requested.filter((scope) => {
    const level = choice[agentAccessArea(scope)] ?? "off";
    return level === "change" || (level === "read" && reads(scope));
  });
}

/** What a connection may do now, per area it reaches. */
export function agentAccessLevels(held: readonly AccessScope[]): AgentAccessChoice {
  const levels: AgentAccessChoice = {};
  for (const scope of held) {
    const area = agentAccessArea(scope);
    if (!reads(scope)) levels[area] = "change";
    else levels[area] ??= "read";
  }
  return levels;
}

/**
 * What each area grants when a person turns it on later. Acting without review, running Today and
 * publishing to it stay out: those come from the review policy and from turning an agent on.
 */
const standardScopes: readonly AccessScope[] = [
  "mail:read",
  "mail:write",
  "tasks:read",
  "tasks:write",
  "goals:read",
  "goals:write",
  "reminders:read",
  "reminders:write",
  "calendar:read",
  "calendar:write",
  "finances:read",
  "finances:write",
  "finances:maintain",
  "notes:read",
  "notes:write",
  "storage:read",
  "storage:write",
  "knowledge:read",
  "knowledge:write",
  "bookmarks:read",
  "today:read",
  "automations:read",
  "audit:read",
  "texting:read",
  "texting:write",
];

/** A connection's permissions after a change. An area the choice leaves out stays as it is. */
export function changedAccessScopes(
  held: readonly AccessScope[],
  choice: AgentAccessChoice,
): AccessScope[] {
  return accessScopeSchema.options.filter((scope) => {
    const level = choice[agentAccessArea(scope)];
    if (level === undefined) return held.includes(scope);
    if (level === "off" || (level === "read" && !reads(scope))) return false;
    return held.includes(scope) || standardScopes.includes(scope);
  });
}

/** The areas the person could turn on for a connection that holds nothing of them yet. */
export function turnedOffAreas(
  held: Iterable<AccessScope>,
  workspaces: readonly AccountSetupWorkspace[],
  withheld: readonly string[] = [],
): AgentAccessArea[] {
  const on = new Set([...held].map(agentAccessArea));
  const possible = new Set(workspaceScopes(standardScopes, workspaces).map(agentAccessArea));
  return agentAccessAreas.filter(
    (area) => possible.has(area) && !on.has(area) && !withheld.includes(area),
  );
}

/** An app's sign-in request, as the app wrote it in the address it opened. */
export const oauthAuthorizeRequestSchema = z.object({
  client_id: z.string().min(1),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal("S256"),
  redirect_uri: z.url(),
  resource: z.url(),
  scope: z.string().optional(),
  state: z.string().max(1024).optional(),
});
export type OAuthAuthorizeRequest = z.infer<typeof oauthAuthorizeRequestSchema>;

/**
 * The request as one opaque token for the approval page's address. Sign-in and the app's router
 * decode an address several times, which would turn the `+` an app may put in `state` into a space.
 */
export function packAuthorizeRequest(request: OAuthAuthorizeRequest): string {
  const fields = new URLSearchParams();
  for (const [key, value] of Object.entries(request))
    if (value !== undefined) fields.set(key, value);
  // URLSearchParams writes ASCII only, which `btoa` needs.
  return btoa(fields.toString()).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** The request a token holds, or null when the link was cut short or edited. */
export function unpackAuthorizeRequest(token: string | null): OAuthAuthorizeRequest | null {
  try {
    const text = atob((token ?? "").replaceAll("-", "+").replaceAll("_", "/"));
    const fields = Object.fromEntries(new URLSearchParams(text));
    return oauthAuthorizeRequestSchema.safeParse(fields).data ?? null;
  } catch {
    return null;
  }
}

export const oauthApprovalInputSchema = z.object({
  request: oauthAuthorizeRequestSchema,
  access: agentAccessChoiceSchema,
  /** The account the page showed. The approval fails if another one is signed in by now. */
  account: z.uuid(),
  /** The earlier connection this one carries on, when the person kept it as the same agent. */
  sameAs: z.uuid().optional(),
});
export type OAuthApprovalInput = z.infer<typeof oauthApprovalInputSchema>;

export type OAuthApproval = {
  clientName: string;
  /** Where the person goes next, such as `claude.ai`. */
  returnsTo: string;
  /** Where to go when the person says no. */
  cancelUrl: string;
  /** Empty when this account has nothing of what the app asked for. */
  options: AgentAccessOption[];
  /** The app works only with everything it asked for, so there is nothing to choose. */
  allOrNothing: boolean;
  /** This app's earlier connection, if it had one. Keeping it carries on its name and schedules. */
  earlier: { connectionId: string; lastUsedAt: string | null; access: AgentAccessChoice } | null;
};
