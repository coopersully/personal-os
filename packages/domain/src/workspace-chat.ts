import { z } from "zod";
import { idSchema } from "./common.js";

/**
 * One channel per workspace. The person and that workspace's agent both write here, and the
 * agent always posts as one identity. See docs/specs/workspace-agents.md, "The channel".
 */

/**
 * A record a message points at, such as a transaction. The channel stores the kind and id; each
 * workspace validates its own kinds and may add string details such as a budget version id.
 */
export const workspaceChatRecordRefSchema = z
  .object({ kind: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/u), id: idSchema })
  .catchall(z.string().max(240));
export type WorkspaceChatRecordRef = z.infer<typeof workspaceChatRecordRefSchema>;

export const workspaceChatAuthorKinds = ["person", "agent"] as const;
export type WorkspaceChatAuthorKind = (typeof workspaceChatAuthorKinds)[number];

/** An agent's own post: not a reply to the person, so it never waits for an answer. */
export const workspaceChatAgentPostSchema = z.strictObject({
  text: z.string().trim().min(1).max(10_000),
  idempotencyKey: z.string().trim().min(1).max(200),
  recordRefs: z.array(workspaceChatRecordRefSchema).max(100).default([]),
});
export type WorkspaceChatAgentPost = z.input<typeof workspaceChatAgentPostSchema>;
