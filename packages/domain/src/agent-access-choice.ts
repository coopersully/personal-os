import { z } from "zod";
import { type AccessScope, accessScopeSchema } from "./auth.js";

/** The parts of nohmi a person decides about when an app connects. */
export const agentAccessAreas = [
  "mail",
  "tasks",
  "calendar",
  "finances",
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
};
