import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { textWorkspaceSchema } from "./texting-workspace.js";

export const textingRoutineRegistrationSchema = z
  .object({
    connectionId: idSchema,
    triggerId: z.string().regex(/^trig_[A-Za-z0-9]{10,100}$/),
    token: z
      .string()
      .regex(/^sk-ant-oat01-[A-Za-z0-9_-]{10,500}$/, "Use the routine’s API trigger token.")
      .meta({ writeOnly: true }),
  })
  .strict();

export const textingAgentSettingsInputSchema = z
  .object({
    scheduleId: idSchema.nullable(),
    subscriptionOnlyConfirmed: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.scheduleId === null || v.subscriptionOnlyConfirmed === true, {
    message:
      "Confirm that paid extra usage is disabled in Claude before enabling automatic replies.",
  });
export const textingAgentWorkSchema = z
  .object({
    domain: z.enum(["mail", "tasks", "calendar", "finances", "knowledge"]),
    key: z.string().trim().min(1).max(80),
    state: z.enum(["pending", "completed", "blocked", "uncertain"]),
    note: z.string().trim().min(1).max(1000),
    references: z.array(z.string().trim().min(1).max(240)).max(10),
  })
  .strict();
const textingAgentInvocationSchema = z.object({ invocationId: idSchema }).strict();
export const textingAgentWorkCursorSchema = z
  .object({ domain: textingAgentWorkSchema.shape.domain, key: textingAgentWorkSchema.shape.key })
  .strict();
export const textingAgentClaimSchema = textingAgentInvocationSchema.extend({
  pendingWorkAfter: textingAgentWorkCursorSchema.optional(),
});
export type TextingAgentClaimInput = z.infer<typeof textingAgentClaimSchema>;
export const textingAgentCheckpointSchema = textingAgentInvocationSchema
  .extend({
    work: z.array(textingAgentWorkSchema).max(20),
    annotations: z
      .array(
        z
          .object({
            messageId: idSchema,
            workspaces: z.array(textWorkspaceSchema).max(4),
            replyToMessageIds: z.array(idSchema).max(25).optional(),
          })
          .strict(),
      )
      .max(25)
      .optional(),
  })
  .strict();
export const textingAgentReplySchema = textingAgentInvocationSchema
  .extend({
    body: z.string().trim().min(1).max(480),
    workspaces: z.array(textWorkspaceSchema).max(4),
    replyToMessageIds: z.array(idSchema).min(1).max(25),
    replyKey: z.string().trim().min(1).max(80).optional(),
    final: z.boolean().optional(),
  })
  .strict();
export const textingAgentRunSchema = z.object({
  id: idSchema,
  state: z.enum(["submitting", "started", "running", "completed", "uncertain", "blocked"]),
  reason: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  hostSessionId: z.string().nullable(),
  replyMessageId: idSchema.nullable(),
  work: z.array(textingAgentWorkSchema),
});
export const textingAgentStatusSchema = z.object({
  chatReady: z.boolean(),
  verifiedAt: isoDateTimeSchema.nullable(),
  enabled: z.boolean(),
  scheduleId: idSchema.nullable(),
  readiness: z.enum([
    "disabled",
    "ready",
    "consent_required",
    "host_unavailable",
    "permission_required",
  ]),
  nextCheckAt: isoDateTimeSchema.nullable().optional(),
  pendingCount: z.number().int().nonnegative(),
  routines: z.array(z.object({ id: idSchema, label: z.string() })),
  runs: z.array(textingAgentRunSchema),
  nextRunCursor: idSchema.nullable(),
  instructions: z.string(),
});
export type TextingAgentSettingsInput = z.infer<typeof textingAgentSettingsInputSchema>;
export type TextingAgentWork = z.infer<typeof textingAgentWorkSchema>;
export type TextingAgentRun = z.infer<typeof textingAgentRunSchema>;
export type TextingAgentStatus = z.infer<typeof textingAgentStatusSchema>;
export type TextingAgentCheckpoint = z.infer<typeof textingAgentCheckpointSchema>;
export type TextingAgentReply = z.infer<typeof textingAgentReplySchema>;
export type TextingAgentClaim = {
  run: TextingAgentRun;
  pendingWork: { runId: string; item: TextingAgentWork }[];
  nextPendingWorkCursor: z.infer<typeof textingAgentWorkCursorSchema> | null;
  messages: {
    id: string;
    text: string;
    occurredAt: string;
    workspaces?: z.infer<typeof textWorkspaceSchema>[];
  }[];
  instructions: string;
};

export const textingAgentRecoverySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("retry") }).strict(),
  z.object({ action: z.literal("close"), hostStopped: z.literal(true) }).strict(),
]);
export type TextingAgentRecovery = z.infer<typeof textingAgentRecoverySchema>;
