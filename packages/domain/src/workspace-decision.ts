import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

// Decimal strings preserve the revision across JS, PostgreSQL and native clients.
export const decisionRevisionSchema = z.string().regex(/^[1-9]\d{0,18}$/);
export const scheduleDecisionUndoSchema = z.strictObject({
  expectedRevision: decisionRevisionSchema,
});
export const scheduleDecisionAnswerSchema = scheduleDecisionUndoSchema.extend({
  choice: z.enum(["accept", "decline"]),
});

/**
 * Each answer and Undo advances the choice even when the source is unchanged.
 * The owner must compare the expected revision again in the same write as the effect.
 */
export function nextDecisionRevision(current: string, expected: string): string | null {
  if (current !== expected || !decisionRevisionSchema.safeParse(current).success) return null;
  const next = (BigInt(current) + 1n).toString();
  return next.length <= 19 ? next : null;
}

export const workspaceDecisionRefSchema = z.object({
  workspace: z.enum(["finances", "mail", "tasks", "calendar"]),
  id: idSchema,
  revision: decisionRevisionSchema,
});
export type WorkspaceDecisionRef = z.infer<typeof workspaceDecisionRefSchema>;
/**
 * Owner-authorized summary. The choice id stays stable across revisions and channels.
 * Several choices can refer to one work item. Only reversible proposals count as decisions.
 * Evidence and dependencies are references, never authority to read or mutate a record.
 */
export const workspaceDecisionProjectionSchema = workspaceDecisionRefSchema.extend({
  accountId: idSchema,
  workId: z.string().min(1),
  kind: z.enum(["proposal", "question", "repair", "direct"]),
  outcome: z.enum(["open", "pending", "resolved", "failed", "superseded"]),
  evidence: z.array(z.string().min(1)),
  deadline: z.union([z.iso.date(), isoDateTimeSchema]).nullable(),
  dependencies: z.array(z.string().min(1)),
  route: z.string().regex(/^\/(?![/\\])[^\\\s]*$/),
  coverage: z.enum(["covered", "stale", "failed", "no_access", "not_connected"]),
});
export type WorkspaceDecisionProjection = z.infer<typeof workspaceDecisionProjectionSchema>;

export const deferWorkspaceDecisionSchema = workspaceDecisionRefSchema.extend({
  date: z.iso.date(),
});
export type DecisionDeferrals = { date: string; deferred: WorkspaceDecisionRef[] };

export const scheduleProposalSchema = z
  .object({
    id: idSchema,
    workspace: z.enum(["tasks", "calendar"]),
    sourceId: idSchema,
    expectedSourceRevision: z.string().min(1).max(64),
    scheduledAt: z.iso.datetime({ offset: true }),
    reason: z.string().trim().min(1).max(400),
  })
  .strict();
export type ScheduleProposalInput = z.infer<typeof scheduleProposalSchema>;
export type ScheduleProposal = ScheduleProposalInput & {
  /** Absent in legacy proposal JSON. Required on versioned writes, independent of the source. */
  decisionRevision?: string;
  /** Receipt for the answered revision restored by Undo, independent of slot eligibility. */
  undoOfRevision?: string;
  title: string;
  previousAt: string | null;
  endsAt: string | null;
  timezone: string;
  /** Monday of the Sunday plan this card belongs to. Absent on every other proposal. */
  weekOf?: string;
  status: "pending" | "accepted" | "declined" | "stale";
};

/**
 * How long an answered decision can be undone. The app offers Undo for ten seconds; the server
 * keeps a little longer so a slow connection can still land the person's Undo.
 */
export const DECISION_UNDO_WINDOW_MS = 2 * 60 * 1000;
