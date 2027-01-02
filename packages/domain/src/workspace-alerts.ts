import { z } from "zod";
import { type WorkspaceAppId, workspaceAppSchema } from "./workspace-apps.js";

/**
 * How each workspace may reach the person on their iPhone. One choice for each workspace, shared by
 * nohmi and the workspace's own app, so it holds wherever its alerts show.
 */

/** `soon` says when a new decision comes up, at most once an hour. `daily` is once a day. */
export const decisionAlertPaceSchema = z.enum(["off", "daily", "soon"]);
export type DecisionAlertPace = z.infer<typeof decisionAlertPaceSchema>;

/** Minutes before an event its alert shows; 0 is when it starts. */
export const eventAlertMinutes = [0, 5, 10, 15, 30, 60] as const;
const eventMinutesSchema = z
  .int()
  .refine((minutes) => (eventAlertMinutes as readonly number[]).includes(minutes), {
    message: "Choose one of the offered times.",
  })
  .nullable();

const workspaceAlertsShape = {
  /** Waiting decisions count on the app's icon. */
  badge: z.boolean(),
  sound: z.boolean(),
  decisions: decisionAlertPaceSchema,
  /** Finances: the agent wrote back. Mail keeps its own list of what to alert about. */
  replies: z.boolean(),
  /** Finances: bookkeeping finished. */
  updates: z.boolean(),
  /** Calendar: how long before an event to alert, or null for never. */
  eventMinutes: eventMinutesSchema,
};
export const workspaceAlertsSchema = z.object(workspaceAlertsShape);
export type WorkspaceAlerts = z.infer<typeof workspaceAlertsSchema>;

export const workspaceAlertsUpdateSchema = workspaceAlertsSchema
  .partial()
  .strict()
  .refine((input) => Object.keys(input).length > 0, { message: "Choose something to change." });
export type WorkspaceAlertsUpdate = z.infer<typeof workspaceAlertsUpdateSchema>;

/** What a workspace does until the person says otherwise. Calm: news about decisions once a day. */
export const defaultWorkspaceAlerts = (workspace: WorkspaceAppId): WorkspaceAlerts => ({
  badge: true,
  sound: true,
  decisions: workspace === "finances" ? "soon" : "daily",
  replies: true,
  updates: true,
  eventMinutes: 10,
});

export const allWorkspaceAlertsSchema = z.object({
  workspaces: z.record(workspaceAppSchema, workspaceAlertsSchema),
});
export type AllWorkspaceAlerts = z.infer<typeof allWorkspaceAlertsSchema>;

/** The app that asks for its badge: nohmi, or a workspace's own. */
export const appBadgeInputSchema = z
  .object({ installationId: z.uuid(), app: workspaceAppSchema.optional() })
  .strict();
export type AppBadgeInput = z.infer<typeof appBadgeInputSchema>;
export type AppBadge = { badge: number };

/** "A decision is waiting." Apple carries the words, so they never say what it is about. */
export const waitingDecisionsBody = (count: number) =>
  count === 1 ? "A decision is waiting." : `${count} decisions are waiting.`;

/** "An event starts in 10 minutes.", told from the time that is really left. */
export function eventAlertBody(startsAt: string, now: Date, count = 1) {
  const minutes = Math.round((Date.parse(startsAt) - now.getTime()) / 60_000);
  const [what, start, are] =
    count === 1 ? ["An event", "starts", "is"] : [`${count} events`, "start", "are"];
  if (minutes <= 0) return `${what} ${are} starting.`;
  if (minutes === 60) return `${what} ${start} in an hour.`;
  return `${what} ${start} in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}
