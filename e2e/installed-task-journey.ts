// NOH-147: the Today → task → complete → return journey shares one seeded record and one final
// API assertion between the Playwright browser journey and the installed iPhone (Maestro) run.
import type { Task } from "@personal-os/domain";

/**
 * The installed iPhone journey and the phone-sized browser project sign in as `qa-loaded`, the
 * persona meant for mutation-heavy QA. The desktop browser project uses `qa-recovery` (the same
 * loaded task set) so both Playwright projects complete their own copy in one disposable
 * database. `demo-full` is avoided: its Today lists the task behind "Show 7 more".
 */
export const journeyAccountKey = "qa-loaded";

/**
 * Fixture record 201 is an open task due today (revision 1) for every populated persona; the
 * demo planning story renames it for `demo-full`.
 */
const journeyTitles: Record<string, string> = {
  "demo-full": "Draft weekly program update",
  "qa-loaded": "Draft weekly product update",
  "qa-recovery": "Draft weekly product update",
};
export function journeyTaskTitle(accountKey: string): string {
  const title = journeyTitles[accountKey];
  if (!title) throw new Error(`No journey task is seeded for ${accountKey}.`);
  return title;
}
/** Mirrors `fixtureId(account, 201)` in apps/api/src/qa-fixtures.ts. */
export function journeyTaskId(accountId: string): string {
  return `${accountId.slice(0, 8)}-0000-4000-8000-${(201).toString(16).padStart(12, "0")}`;
}

/** Reads one authenticated JSON resource and throws on a non-2xx response. */
export type JourneyRead = (path: string) => Promise<unknown>;

type AuditEvent = { action: string; entityId: string; createdAt: string };

/** The seeded journey task as the API currently records it. */
export async function readJourneyTask(
  read: JourneyRead,
  account: { id: string; key: string },
): Promise<Task> {
  const { task } = (await read(`/v1/tasks/${journeyTaskId(account.id)}`)) as { task: Task };
  if (task.title !== journeyTaskTitle(account.key))
    throw new Error(`Journey task ${task.id} is titled "${task.title}".`);
  return task;
}

/** The record a journey must start from; a reused database would make the final check lie. */
export function assertJourneyStart(task: Task): void {
  if (task.lifecycle !== "open" || task.completedAt !== null)
    throw new Error(`Journey task must start open; found ${task.lifecycle}.`);
}

export type JourneyCompletion = {
  task: Task;
  completedEvents: number;
};

/**
 * The final API record both journeys must reach: the same task id, completed exactly once at the
 * revision after the one the person saw, with exactly one `task.completed` audit event.
 */
export async function assertSingleCompletion(
  read: JourneyRead,
  before: Pick<Task, "id" | "revision">,
): Promise<JourneyCompletion> {
  const { task } = (await read(`/v1/tasks/${before.id}`)) as { task: Task };
  const problems: string[] = [];
  if (task.id !== before.id) problems.push(`id ${task.id} != ${before.id}`);
  if (task.lifecycle !== "completed") problems.push(`lifecycle ${task.lifecycle} != completed`);
  if (!task.completedAt) problems.push("completedAt is null");
  if (task.cancelledAt !== null) problems.push("cancelledAt is set");
  if (task.deletedAt !== null) problems.push("deletedAt is set");
  if (task.revision !== before.revision + 1)
    problems.push(`revision ${task.revision} != ${before.revision + 1}`);
  const { events } = (await read("/v1/audit?limit=100")) as { events: AuditEvent[] };
  const completedEvents = events.filter(
    (event) => event.entityId === before.id && event.action === "task.completed",
  ).length;
  if (completedEvents !== 1) problems.push(`${completedEvents} task.completed audit events != 1`);
  if (problems.length)
    throw new Error(`Journey completion record is wrong: ${problems.join("; ")}`);
  return { task, completedEvents };
}
