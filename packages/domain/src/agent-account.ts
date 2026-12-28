import { z } from "zod";
import type { AgentAccessArea, AgentAccessChoice } from "./agent-access-choice.js";
import type { AccessScope } from "./auth.js";
import type { WorkspaceAgentKey } from "./workspace-agents.js";

export const agentPlatformSchema = z.enum(["claude", "codex", "other", "unknown"]);
export type AgentPlatform = z.infer<typeof agentPlatformSchema>;
export const agentAccountUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    accountLabel: z.string().trim().max(80).nullable().optional(),
    platform: agentPlatformSchema.optional(),
  })
  .strict();
export const agentAccountLinkSchema = z
  .object({
    agentAccountId: z.uuid().nullable(),
    platform: agentPlatformSchema.optional(),
  })
  .strict();
export const agentAccountRegistrationSchema = z
  .object({ platform: agentPlatformSchema.optional() })
  .strict();
export const agentAccountSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  platform: agentPlatformSchema,
  displayName: z.string().min(1).max(80),
  accountLabel: z.string().max(80).nullable(),
  avatarSeed: z.uuid(),
  avatarVersion: z.literal(1),
  identitySource: z.enum(["connection", "user_confirmed"]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type AgentAccount = z.infer<typeof agentAccountSchema>;
export type AgentAccountConnection = {
  id: string;
  label: string;
  agentAccountId: string | null;
  scopes: AccessScope[];
  active: boolean;
  lastUsedAt: string | null;
};
export type AgentAccountDirectory = {
  accounts: AgentAccount[];
  connections: AgentAccountConnection[];
};
/** One app or key that can reach nohmi, with everything the Agents page says about it. */
export type ConnectedApp = {
  /** The connection. It stays the same when the app signs in again as the same agent. */
  id: string;
  /** An app signed in on nohmi's own page. A key was made by hand for a script or a machine. */
  kind: "app" | "key";
  /** The name the person gave it, or else what it calls itself. */
  name: string;
  /** Where an app signed in from, such as `claude.ai`. A name alone proves nothing. */
  returnsTo: string | null;
  account: AgentAccount | null;
  /** What it may do, per area it reaches. */
  access: AgentAccessChoice;
  /** Where it may also do what cannot be undone, once the person stops being asked first. */
  actsAlone: AgentAccessArea[];
  /** It works only with everything it has, so there is nothing to choose. */
  allOrNothing: boolean;
  /** False when it ran agents and its sign-in ended without the person disconnecting it. */
  live: boolean;
  connectedAt: string;
  lastUsedAt: string | null;
  /** When a key stops working. An app renews its own sign-in. */
  expiresAt: string | null;
  /** The agents whose schedule it holds. */
  agents: WorkspaceAgentKey[];
};
/** A display name is stable presentation, never a credential or matching key. */
export function generatedAgentName(seed: string): string {
  const adjectives = ["Amber", "Silver", "Quiet", "Cedar", "Bright", "Gentle", "Indigo", "Golden"];
  const nouns = ["Finch", "Pine", "Maple", "Heron", "Otter", "Willow", "Robin", "Aspen"];
  const value = Number.parseInt(seed.replaceAll("-", "").slice(0, 8), 16) || 0;
  return `${adjectives[value % adjectives.length]} ${nouns[Math.floor(value / adjectives.length) % nouns.length]} ${seed.slice(-4)}`;
}

// Version 1 is a fixed table. Changing its order or length would reassign existing accounts.
export const agentPortraitPoses = [
  "listen",
  "greet",
  "consider",
  "present",
  "lean",
  "fold",
  "acknowledge",
  "celebrate",
  "ready",
] as const;

export function agentPortraitPose(account: Pick<AgentAccount, "avatarSeed" | "avatarVersion">) {
  let hash = 2166136261;
  for (const character of `${account.avatarVersion}:${account.avatarSeed}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0;
  }
  return agentPortraitPoses[hash % agentPortraitPoses.length]!;
}
