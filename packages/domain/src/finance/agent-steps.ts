import { z } from "zod";
import { idSchema } from "../common.js";

/** The Finance agent's default steps, in the order it runs them each hour. */
export const financeAgentStepIds = [
  "chat",
  "connection",
  "maintenance",
  "context",
  "monthly",
  "budget",
  "inbox",
  "report",
] as const;
export type FinanceAgentStepId = (typeof financeAgentStepIds)[number];

/**
 * Steps the person cannot turn off or reword.
 *
 * - `chat` carries the Chat challenge handshake and the rule that text never authorizes
 *   financial effects; without it the agent cannot answer the person safely.
 * - `connection` binds the run to its original schedule and reports honest host state.
 * - `maintenance` is the only supported way to continue, start or resume a run and carries the
 *   rules against rebinding authority or evading a blocker.
 * - `budget` carries owner approval of each budget activation, an owner-consent boundary.
 *
 * Rewording any of these could break the hourly protocol or blur who approved what, so they stay
 * exactly as nohmi writes them. The remaining steps describe how the agent works and are the
 * person's to shape.
 */
export const lockedFinanceAgentStepIds = [
  "chat",
  "connection",
  "maintenance",
  "budget",
] as const satisfies readonly FinanceAgentStepId[];

export function isLockedFinanceAgentStep(id: string): boolean {
  return (lockedFinanceAgentStepIds as readonly string[]).includes(id);
}

/** The fence marking the person's own wording in the rendered pack. */
export const financeAgentPersonStepTag = "person_step";

export const FINANCE_AGENT_STEP_TEXT_MAX = 1000;
export const FINANCE_AGENT_STEP_TITLE_MAX = 80;
export const FINANCE_AGENT_ADDED_STEPS_MAX = 5;

const unfenced = (value: string) => !value.toLowerCase().includes(financeAgentPersonStepTag);
const personText = z
  .string()
  .trim()
  .min(1)
  .max(FINANCE_AGENT_STEP_TEXT_MAX)
  .refine(unfenced, "Steps can't contain the person_step marker.");
const personTitle = z
  .string()
  .trim()
  .min(1)
  .max(FINANCE_AGENT_STEP_TITLE_MAX)
  .refine((value) => !/[\r\n]/.test(value), "Titles fit on one line.")
  .refine(unfenced, "Titles can't contain the person_step marker.");

/** The person's choice for one default step: on or off, and optionally their own wording. */
export const financeAgentStepOverrideSchema = z
  .object({
    id: z.enum(financeAgentStepIds),
    enabled: z.boolean(),
    text: personText.nullable(),
  })
  .strict();
export type FinanceAgentStepOverride = z.infer<typeof financeAgentStepOverrideSchema>;

/** A step the person wrote themselves. It runs after the default steps, in the saved order. */
export const financeAgentAddedStepSchema = z
  .object({
    id: idSchema,
    title: personTitle,
    text: personText,
    enabled: z.boolean(),
  })
  .strict();
export type FinanceAgentAddedStep = z.infer<typeof financeAgentAddedStepSchema>;

export const financeAgentStepOverlaySchema = z
  .object({
    defaults: z.array(financeAgentStepOverrideSchema).max(financeAgentStepIds.length),
    added: z.array(financeAgentAddedStepSchema).max(FINANCE_AGENT_ADDED_STEPS_MAX),
  })
  .strict()
  .superRefine((overlay, context) => {
    const seen = new Set<string>();
    for (const [index, step] of overlay.defaults.entries()) {
      if (seen.has(step.id))
        context.addIssue({ code: "custom", path: ["defaults", index, "id"], message: "Repeated." });
      seen.add(step.id);
      if (isLockedFinanceAgentStep(step.id) && (!step.enabled || step.text !== null))
        context.addIssue({
          code: "custom",
          path: ["defaults", index],
          message: "This step is locked; it can't be turned off or reworded.",
        });
    }
    const added = new Set<string>();
    for (const [index, step] of overlay.added.entries()) {
      if (added.has(step.id))
        context.addIssue({ code: "custom", path: ["added", index, "id"], message: "Repeated." });
      added.add(step.id);
    }
  });
export type FinanceAgentStepOverlay = z.infer<typeof financeAgentStepOverlaySchema>;

export const emptyFinanceAgentStepOverlay: FinanceAgentStepOverlay = { defaults: [], added: [] };

export const updateFinanceAgentStepsInputSchema = z
  .object({
    /** The version last read; 0 when nothing has been saved yet. */
    expectedVersion: z.int().nonnegative(),
    overlay: financeAgentStepOverlaySchema,
  })
  .strict();
export type UpdateFinanceAgentStepsInput = z.infer<typeof updateFinanceAgentStepsInputSchema>;

/** One row as the person and agents see it, defaults first and the person's own steps after. */
export const financeAgentStepViewSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["default", "added"]),
    title: z.string().min(1),
    /** nohmi's wording, with the schedule ID and host rule shown as placeholders; null when added. */
    defaultText: z.string().nullable(),
    /** The wording the agent follows when the step is on. */
    text: z.string().min(1),
    reworded: z.boolean(),
    enabled: z.boolean(),
    locked: z.boolean(),
  })
  .strict();
export type FinanceAgentStepView = z.infer<typeof financeAgentStepViewSchema>;

export const financeAgentStepsSchema = z
  .object({
    /** Optimistic-concurrency version of the person's overlay; 0 until first saved. */
    version: z.int().nonnegative(),
    /** Version of nohmi's default wording. The person's overlay does not change it. */
    instructionVersion: z.int().positive(),
    steps: z.array(financeAgentStepViewSchema),
    overlay: financeAgentStepOverlaySchema,
    updatedAt: z.string().nullable(),
    authority: z.literal("person_steps_never_authorize"),
  })
  .strict();
export type FinanceAgentSteps = z.infer<typeof financeAgentStepsSchema>;
