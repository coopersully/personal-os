import { type Database, tasksAgentItems } from "@personal-os/database";
import {
  createReminderInputSchema,
  createTaskInputSchema,
  type ManagedMailDecision,
  type ManagedMailOffer,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors.js";
import { createReminderService } from "../tasks/reminder-service.js";
import { createTaskService } from "../tasks/service.js";
import type { Principal } from "../types.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type By = { principal: Principal; requestId: string };

/** Tasks and reminders written inside Mail's own transaction, so a yes makes both changes or none. */
function writers(tx: Tx, now: () => Date) {
  const db = tx as unknown as Database;
  return {
    reminders: createReminderService({ db, now }),
    // Only moving a task between projects uses the secret, which an offer never does.
    tasks: createTaskService({ db, now, movePreviewSecret: "" }),
  };
}

/** Refuses an offer that is already too late, or that Tasks has asked about from the same message. */
export async function checkOffer(
  tx: Tx,
  userId: string,
  offer: ManagedMailOffer,
  messageId: string,
  now: Date,
) {
  if (offer.kind === "reminder" && Date.parse(offer.at) <= now.getTime())
    throw new AppError("invalid_request", "Choose a reminder time that is still ahead.");
  if (offer.kind === "event") return;
  const [asked] = await tx
    .select({ status: tasksAgentItems.status })
    .from(tasksAgentItems)
    .where(
      and(
        eq(tasksAgentItems.userId, userId),
        eq(tasksAgentItems.kind, "suggestion"),
        eq(tasksAgentItems.mailMessageId, messageId),
      ),
    );
  // A reminder ahead of the deadline still adds something to a task the person said yes to.
  if (asked && !(offer.kind === "reminder" && asked.status === "accepted"))
    throw new AppError(
      "conflict",
      "Tasks already asked about this message. Don’t ask the person again.",
    );
}

/** Makes what the person said yes to. An event is saved from its own form, where it can be checked. */
export async function acceptOffer(
  tx: Tx,
  now: () => Date,
  card: ManagedMailDecision,
  by: By,
): Promise<NonNullable<ManagedMailDecision["accepted"]>> {
  const { offer } = card;
  if (!offer || offer.kind === "event")
    throw new AppError("invalid_request", "This decision has no reminder or task to add.");
  const notes = `${card.summary}\n\nFrom Mail: ${card.sourceSender}`;
  const { reminders, tasks } = writers(tx, now);
  if (offer.kind === "task") {
    const task = await tasks.create(
      createTaskInputSchema.parse({ title: offer.title, notes, dueAt: offer.dueAt }),
      by,
    );
    return { kind: "task", id: task.id, revision: String(task.revision) };
  }
  if (Date.parse(offer.at) <= now().getTime())
    throw new AppError("invalid_request", "The time for this reminder has passed.");
  const reminder = await reminders.create(
    createReminderInputSchema.parse({ title: offer.title, notes, dueAt: offer.at }),
    { ...by, policy: "approve_each" },
  );
  return { kind: "reminder", id: reminder.id, revision: reminder.updatedAt };
}

/** Undo: puts what the yes made in Trash, unless the person has changed it since. */
export async function withdrawOffer(
  tx: Tx,
  now: () => Date,
  made: NonNullable<ManagedMailDecision["accepted"]>,
  by: By,
) {
  const { reminders, tasks } = writers(tx, now);
  if (made.kind === "task")
    await tasks.trash(made.id, { expectedRevision: Number(made.revision) }, by);
  else await reminders.delete(made.id, { ...by, policy: "approve_each" }, made.revision);
}
