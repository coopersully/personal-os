import { z } from "zod";
import { idSchema } from "./common.js";

export const workspaceDecisionRefSchema = z.object({
  workspace: z.enum(["finances", "mail", "tasks", "calendar"]),
  id: idSchema,
  revision: z.string().regex(/^[1-9]\d{0,18}$/),
});
export type WorkspaceDecisionRef = z.infer<typeof workspaceDecisionRefSchema>;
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
  title: string;
  previousAt: string | null;
  endsAt: string | null;
  timezone: string;
  status: "pending" | "accepted" | "declined" | "stale";
};

/**
 * How long an answered decision can be undone. The app offers Undo for ten seconds; the server
 * keeps a little longer so a slow connection can still land the person's Undo.
 */
export const DECISION_UNDO_WINDOW_MS = 2 * 60 * 1000;
