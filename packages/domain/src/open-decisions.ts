import { z } from "zod";
import { isoDateTimeSchema } from "./common.js";
import { isLocalToday, shortClock } from "./today-headline.js";

/**
 * Every yes or no that waits for the person, counted the way the app asks them: one for each card.
 * Read by the Decisions widget. It answers nothing; each question opens where it can be answered.
 */
export const openDecisionSchema = z.object({
  /** Stable while the same question waits. */
  id: z.string().min(1),
  question: z.string().min(1),
  /** The one line that says what it is about. */
  detail: z.string().nullable(),
  /** In-app path of the stack that asks it; native clients prefix `personal-os://`. */
  path: z.string().startsWith("/"),
});
export type OpenDecision = z.infer<typeof openDecisionSchema>;

export const openDecisionWorkspaceSchema = z.object({
  workspace: z.enum(["mail", "finances", "calendar", "tasks"]),
  /**
   * `covered`: everything this workspace asks was read. `failed`: some of it couldn't be, so more
   * may wait than `count` says. `no_access`: this account can't open the workspace.
   */
  coverage: z.enum(["covered", "failed", "no_access"]),
  count: z.int().nonnegative(),
  /** The question in front; null when nothing waits. */
  front: openDecisionSchema.nullable(),
});
export type OpenDecisionWorkspace = z.infer<typeof openDecisionWorkspaceSchema>;

export const openDecisionsSchema = z.object({
  version: z.literal(1),
  /** The workspace whose question comes first is first. */
  workspaces: z.array(openDecisionWorkspaceSchema).max(4),
  generatedAt: isoDateTimeSchema,
});
export type OpenDecisions = z.infer<typeof openDecisionsSchema>;
export const openDecisionsResponseSchema = z.object({ decisions: openDecisionsSchema });

const DAYS_NAMED_MS = 6 * 86_400_000;

/** "11:00", "Tuesday at 9:00" or "December 29 at 9:00", with no day named for today. */
export function dayAndClock(at: string, now: Date, timeZone: string) {
  const clock = shortClock(at, timeZone);
  if (isLocalToday(at, now, timeZone)) return { day: null, clock };
  const near = Date.parse(at) - now.getTime() < DAYS_NAMED_MS;
  const day = new Intl.DateTimeFormat("en-US", {
    ...(near ? { weekday: "long" } : { month: "long", day: "numeric" }),
    timeZone,
  }).format(new Date(at));
  return { day, clock };
}

/** The question a proposed time asks, in the app and on a widget. */
export function scheduleQuestion({
  workspace,
  title,
  at,
  now,
  timeZone,
}: {
  workspace: "tasks" | "calendar";
  title: string;
  at: string;
  now: Date;
  timeZone: string;
}): string {
  const { day, clock } = dayAndClock(at, now, timeZone);
  const when = day ? `${day} at ${clock}` : clock;
  return workspace === "calendar"
    ? `Move “${title}” to ${when}?`
    : `Do “${title}” ${day ? "on" : "at"} ${when}?`;
}
