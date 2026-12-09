import { z } from "zod";

/**
 * Features a client may rely on only when the server it talks to says it has them. Keys are
 * additive: a released key is never removed or renamed, so an older client keeps working.
 */
export const serverCapabilityKeys = [
  "finance.glance",
  "finance.setup_draft",
  "finance.setup_mail_accounts",
  "finance.rollover",
  "finance.loop_health",
  "finance.account_supersession",
  "mail.managed_decisions",
] as const;
export const serverCapabilityKeySchema = z.enum(serverCapabilityKeys);
export type ServerCapabilityKey = z.infer<typeof serverCapabilityKeySchema>;

export const serverCapabilitiesSchema = z.object({
  /** The deployed commit, or null on a build that carries no provenance. */
  release: z.object({
    sha: z
      .string()
      .regex(/^[a-f0-9]{40}$/u)
      .nullable(),
  }),
  // Unknown keys from a newer server are kept as plain strings, never a parse failure.
  features: z.array(z.string().trim().min(1).max(100)).max(500),
});
export type ServerCapabilities = z.infer<typeof serverCapabilitiesSchema>;

export function hasServerCapability(
  capabilities: Pick<ServerCapabilities, "features"> | null | undefined,
  key: ServerCapabilityKey,
): boolean {
  return capabilities?.features.includes(key) ?? false;
}
