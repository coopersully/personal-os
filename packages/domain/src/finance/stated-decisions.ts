import { z } from "zod";

/**
 * A financial decision the person stated to an agent, recorded by that agent.
 *
 * This is deliberately not a user-session decision: it keeps the agent as the
 * actor and the person as the decider, together with the person's own words.
 * It only verifies an unverified historical categorization effect (the kind of
 * review confirmation that blocks Finance upkeep). Approvals and declines that
 * policy reserves for the owner in nohmi are out of scope.
 */
export const financeStatedDecisionInputSchema = z
  .object({
    effectId: z.uuid(),
    transactionId: z.uuid(),
    expectedTransactionUpdatedAt: z.iso.datetime({ offset: true }),
    /** The category the person stated. Equal to the current category to confirm it. */
    categoryId: z.uuid(),
    /** The person's own words, quoted or closely paraphrased by the agent. */
    statement: z.string().trim().min(1).max(1_000),
    /** When the person said it. */
    statedAt: z.iso.datetime({ offset: true }),
  })
  .strict();
export type FinanceStatedDecisionInput = z.infer<typeof financeStatedDecisionInputSchema>;

export const recordFinanceStatedDecisionsInputSchema = z
  .object({ decisions: z.array(financeStatedDecisionInputSchema).min(1).max(50) })
  .strict()
  .superRefine((input, context) => {
    const seen = new Set<string>();
    for (const [index, decision] of input.decisions.entries()) {
      if (seen.has(decision.effectId))
        context.addIssue({
          code: "custom",
          message: "Each effect may appear only once.",
          path: ["decisions", index, "effectId"],
        });
      seen.add(decision.effectId);
    }
  });
export type RecordFinanceStatedDecisionsInput = z.infer<
  typeof recordFinanceStatedDecisionsInputSchema
>;

export const financeStatedDecisionRecordSchema = z.object({
  /** The immutable revision that carries the stated decision; use it to undo. */
  decisionId: z.uuid(),
  effectId: z.uuid(),
  transactionId: z.uuid(),
  outcome: z.enum(["confirmed", "corrected"]),
  category: z.object({ before: z.string().nullable(), after: z.string() }),
  provenance: z.object({
    actorType: z.literal("agent"),
    actorId: z.string().min(1),
    decidedBy: z.literal("owner"),
    statement: z.string(),
    statedAt: z.iso.datetime({ offset: true }),
    recordedAt: z.iso.datetime(),
  }),
  transactionUpdatedAt: z.iso.datetime(),
});
export type FinanceStatedDecisionRecord = z.infer<typeof financeStatedDecisionRecordSchema>;

export const financeStatedDecisionsResultSchema = z.object({
  recorded: z.array(financeStatedDecisionRecordSchema),
  remainingUnverifiedEffects: z.int().nonnegative(),
});
export type FinanceStatedDecisionsResult = z.infer<typeof financeStatedDecisionsResultSchema>;

/** Undo is exact: it applies only while the transaction is as the decision left it. */
export const undoFinanceStatedDecisionInputSchema = z
  .object({ expectedTransactionUpdatedAt: z.iso.datetime({ offset: true }) })
  .strict();
export type UndoFinanceStatedDecisionInput = z.infer<typeof undoFinanceStatedDecisionInputSchema>;

export const financeStatedDecisionUndoSchema = z.object({
  decisionId: z.uuid(),
  transactionId: z.uuid(),
  undoneAt: z.iso.datetime(),
  category: z.object({ before: z.string(), after: z.string().nullable() }),
  transactionUpdatedAt: z.iso.datetime(),
});
export type FinanceStatedDecisionUndo = z.infer<typeof financeStatedDecisionUndoSchema>;
