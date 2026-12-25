import { z } from "zod";
import { agentLastRunSchema, agentRunOutcomeSchema } from "./agent-setup.js";
import {
  automationHostSurfaceSchema,
  scheduledAutomationHostTriggerSchema,
} from "./automation-host-continuation.js";
import { idSchema, isoDateTimeSchema } from "./common.js";

/**
 * The person's own automations: what they asked for in their words, split into steps by their
 * agent, and run on a schedule in Claude or Codex. nohmi keeps the steps, serves them fresh on
 * every run and records how each run went. See docs/product/automation-hosts.md.
 */
export const customAutomationLimit = 30;

export const customAutomationIcons = [
  "bolt",
  "calendar",
  "cart",
  "gift",
  "mail",
  "note",
  "people",
  "receipt",
  "star",
  "tasks",
  "today",
  "wallet",
] as const;
export const customAutomationIconSchema = z.enum(customAutomationIcons);
export type CustomAutomationIcon = z.infer<typeof customAutomationIconSchema>;

export const customAutomationWorkspaces = ["tasks", "calendar", "mail", "finances"] as const;
export type CustomAutomationWorkspace = (typeof customAutomationWorkspaces)[number];
/** What a run may do in each workspace. `write` never covers sending, moving money or deleting. */
export const automationAccessLevelSchema = z.enum(["off", "read", "write"]);
export type AutomationAccessLevel = z.infer<typeof automationAccessLevelSchema>;
const level = automationAccessLevelSchema.default("off");
export const automationAccessSchema = z
  .object({ tasks: level, calendar: level, mail: level, finances: level })
  .strict();
export type AutomationAccess = z.infer<typeof automationAccessSchema>;

export const customAutomationStepSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(1_000),
  })
  .strict();
export type CustomAutomationStep = z.infer<typeof customAutomationStepSchema>;
const stepsSchema = z.array(customAutomationStepSchema).max(12);
const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .refine((value) => !/\p{Cc}/u.test(value), "Use one line.");
const requestSchema = z.string().trim().min(1).max(2_000);

export const createCustomAutomationSchema = z
  .object({
    /** Left out, the first words of the request stand in until the agent gives it a name. */
    name: nameSchema.optional(),
    icon: customAutomationIconSchema.default("bolt"),
    /** What it should do, in the person's own words. */
    request: requestSchema,
    steps: stepsSchema.default([]),
    hostSurface: automationHostSurfaceSchema,
    trigger: scheduledAutomationHostTriggerSchema,
    access: automationAccessSchema.prefault({}),
  })
  .strict();
export type CreateCustomAutomationInput = z.input<typeof createCustomAutomationSchema>;

export const updateCustomAutomationSchema = z
  .object({
    expectedVersion: z.int().positive(),
    name: nameSchema.optional(),
    icon: customAutomationIconSchema.optional(),
    request: requestSchema.optional(),
    steps: stepsSchema.min(1).optional(),
    hostSurface: automationHostSurfaceSchema.optional(),
    trigger: scheduledAutomationHostTriggerSchema.optional(),
    access: automationAccessSchema.optional(),
    paused: z.boolean().optional(),
    /** Its scheduled task is gone or broken, so its app should make or repair it. */
    setUpAgain: z.literal(true).optional(),
  })
  .strict();
export type UpdateCustomAutomationInput = z.input<typeof updateCustomAutomationSchema>;

export const finishCustomAutomationSetupSchema = z
  .object({
    expectedVersion: z.int().positive(),
    hostSurface: automationHostSurfaceSchema,
    /** The scheduled task's own ID, when the app shows one. */
    hostAutomationId: z.string().trim().min(1).max(240).optional(),
  })
  .strict();
export type FinishCustomAutomationSetupInput = z.input<typeof finishCustomAutomationSetupSchema>;

/** The app a run started in, so a task left behind in the other app is told to stop. */
export const startCustomAutomationRunSchema = z
  .object({ hostSurface: automationHostSurfaceSchema })
  .strict();
export type StartCustomAutomationRunInput = z.input<typeof startCustomAutomationRunSchema>;

export const finishCustomAutomationRunSchema = z
  .object({
    runId: idSchema,
    outcome: agentRunOutcomeSchema,
    summary: z.string().trim().min(1).max(280),
  })
  .strict();
export type FinishCustomAutomationRunInput = z.input<typeof finishCustomAutomationRunSchema>;

export const customAutomationSchema = z.object({
  id: idSchema,
  version: z.int().positive(),
  name: nameSchema,
  icon: customAutomationIconSchema,
  request: z.string(),
  steps: z.array(customAutomationStepSchema),
  /** What it is for changed after its steps were written, so the next run rewrites them. */
  stepsOutdated: z.boolean(),
  access: automationAccessSchema,
  /** Workspaces it may use that its app's connection has no permission for yet. */
  needs: z.array(z.enum(customAutomationWorkspaces)),
  /** What its scheduled task is called in its app. A new name here doesn't rename it there. */
  taskName: z.string().nullable(),
  surface: automationHostSurfaceSchema,
  trigger: scheduledAutomationHostTriggerSchema,
  /** `setup` until its app has created the scheduled task. */
  state: z.enum(["setup", "on", "paused"]),
  /** Since when its app has had something to set up or move. Null when nothing is waiting. */
  waitingSince: isoDateTimeSchema.nullable(),
  /** False when the app that ran it is no longer connected to nohmi. */
  connected: z.boolean(),
  nextRunAt: isoDateTimeSchema.nullable(),
  lastRun: agentLastRunSchema.nullable(),
});
export type CustomAutomation = z.infer<typeof customAutomationSchema>;

/** For the agent's app: the scheduled task to create or update. */
export type CustomAutomationPlan = {
  automationId: string;
  expectedVersion: number;
  /** The only app that should do this setup. */
  surface: z.infer<typeof automationHostSurfaceSchema>;
  trigger: z.infer<typeof scheduledAutomationHostTriggerSchema>;
  /** Why this connection can't run it yet, for the person. Null when it can. */
  blocked: string | null;
  taskName: string;
  cron: string | null;
  /** The scheduled task's whole prompt. */
  prompt: string;
  /** The scheduled task already saved. Update it instead of adding another. */
  existingTaskId: string | null;
  existingTaskName: string | null;
};
export type CustomAutomationList = {
  asOf: string;
  automations: CustomAutomation[];
  /** Only for agents: what is waiting to be set up in their app, and how. */
  setups: CustomAutomationPlan[];
  steps: string[];
};
export type SavedCustomAutomation = {
  automation: CustomAutomation;
  /** What the person sends to their agent, or null when its app has nothing to do. */
  request: string | null;
  /** The same for an agent that made the change: what is left to do in its app. */
  setup: CustomAutomationPlan | null;
  steps: string[];
};
export type StartCustomAutomationRunResult =
  | { state: "off"; instructions: string }
  | { state: "on"; runId: string; startedAt: string; since: string; instructions: string };

/** What the person sends to their agent to set up, or move, one of their automations. */
export function customAutomationRequest(name: string, change = false) {
  const start = `${change ? "Update" : "Set up"} my nohmi automation “${name}”. Using my nohmi connector, call list_automations and follow its setup steps for this one.`;
  return change
    ? `${start} Change its scheduled task to match, or create it if this app doesn’t have it.`
    : `${start} Split what I wrote into steps, create one scheduled task, then do a first run here so I can see it work.`;
}
/** What the person sends to bring in a scheduled task they already have. */
export const adoptAutomationRequest =
  "Add one of my scheduled tasks to nohmi. Show me the scheduled tasks I have in this app and ask which one. Then, using my nohmi connector, call create_automation with what it does, its steps and its schedule, and follow the steps it returns to update that same task. Don’t create a second one.";
