import type { createApiClient } from "@personal-os/api-client";
import { formatDateOnly, type Task, type TaskWorkspaceItem } from "@personal-os/domain";
import type { RowAction } from "../../components/row-action-button";
import { actWithUndo, isOpen, useTaskAction, useTaskApi } from "./data";
import { useLocalDay } from "./today-data";
import { dayAhead, itemDay, type LocalDay } from "./today-items";

type Api = ReturnType<typeof createApiClient>;

/** Plans an item for a day from today. Returns what puts it back. */
export async function moveItem(
  api: Api,
  item: TaskWorkspaceItem,
  day: LocalDay,
  days: number,
): Promise<() => Promise<unknown>> {
  const target = dayAhead(day, days);
  if (item.kind === "task") {
    const { id, revision, workDay } = item.record;
    const saved = await api.updateTask(id, { workDay: target.date, expectedRevision: revision });
    return () => api.updateTask(id, { workDay: workDay ?? null, expectedRevision: saved.revision });
  }
  // A reminder has only its time, so today is an hour from now.
  const { id, updatedAt, dueAt } = item.record;
  const at = days ? target.at : new Date(Date.now() + 3_600_000).toISOString();
  const saved = await api.updateReminder(id, { dueAt: at, expectedUpdatedAt: updatedAt });
  return () => api.updateReminder(id, { dueAt, expectedUpdatedAt: saved.updatedAt });
}

/** Skips one date of a repeating task, with its own words for what comes next. */
export const skipFeedback = ({ next }: Awaited<ReturnType<Api["skipTask"]>>) => ({
  message: next?.occurrenceDate
    ? `Skipped. Next is ${formatDateOnly(next.occurrenceDate, { day: "numeric", month: "short", weekday: "short" })}`
    : "Skipped. No more dates",
});

/** Already planned for that day, so the menu doesn't offer it again. */
const plannedFor = (item: TaskWorkspaceItem, day: LocalDay, days: number) =>
  item.kind === "task"
    ? item.record.workDay === dayAhead(day, days).date
    : days === 0 && !!item.record.dueAt && itemDay(item, day) === "today";

/**
 * What holding or swiping a task or reminder does, the same on every list that shows one. `complete`
 * is the list's own way to finish an item, so its circle and its swipe never differ.
 */
export function useItemActions(complete: (item: TaskWorkspaceItem) => void, busy = false) {
  const api = useTaskApi();
  const action = useTaskAction();
  const day = useLocalDay();
  const disabled = busy || action.pending;
  const move = (item: TaskWorkspaceItem, days: number, message: string) =>
    void action.run<() => Promise<unknown>, unknown>(
      "Moving…",
      () => moveItem(api, item, day, days),
      undefined,
      undefined,
      () => ({ message }),
      (undo) => undo(),
    );
  const skip = (task: Task) =>
    void action.run(
      "Skipping…",
      () => api.skipTask(task.id, { expectedRevision: task.revision }),
      undefined,
      undefined,
      skipFeedback,
      ({ task: skipped }) => api.reopenTask(skipped.id, { expectedRevision: skipped.revision }),
    );
  return (
    item: TaskWorkspaceItem,
    /** Starts a selection with this item, on a list that has one. */
    onSelect?: () => void,
  ): {
    hold: RowAction[];
    swipe?: { left?: RowAction; right?: RowAction };
  } => {
    const select: RowAction[] = onSelect
      ? [{ id: "select", label: "Select", icon: "check", onPress: onSelect }]
      : [];
    if (item.readOnly || item.deletedAt) return { hold: select };
    const trash: RowAction = {
      id: "trash",
      label: "Move to Trash",
      icon: "trash",
      destructive: true,
      disabled,
      onPress: () =>
        void action.run(
          "Moving to Trash…",
          () => actWithUndo(api, item, "trash"),
          undefined,
          undefined,
          () => ({ message: "Moved to Trash" }),
          (receipt) => receipt.undo(),
        ),
    };
    if (!isOpen(item)) return { hold: [...select, trash] };
    const task = item.kind === "task" ? item.record : null;
    const days: RowAction[] = [
      { id: "today", label: "Do today", days: 0, icon: "today", done: "Moved to today" } as const,
      {
        id: "tomorrow",
        label: "Move to tomorrow",
        days: 1,
        icon: "calendar",
        done: "Moved to tomorrow",
      } as const,
      {
        id: "next-week",
        label: "Move to next week",
        days: 7,
        icon: "clock",
        done: "Moved to next week",
      } as const,
    ]
      .filter(({ days }) => !plannedFor(item, day, days))
      .map(({ id, label, icon, days, done }) => ({
        id,
        label,
        icon,
        disabled,
        onPress: () => move(item, days, done),
      }));
    return {
      hold: [
        ...days,
        ...(task?.recurrence
          ? [
              {
                id: "skip",
                label: "Skip this one",
                icon: "refresh" as const,
                disabled,
                onPress: () => skip(task),
              },
            ]
          : []),
        ...select,
        trash,
      ],
      swipe: {
        right: {
          id: "done",
          label: "Done",
          icon: "check",
          disabled,
          onPress: () => complete(item),
        },
        ...(!plannedFor(item, day, 1) && {
          left: {
            id: "tomorrow",
            label: "Tomorrow",
            icon: "calendar" as const,
            disabled,
            onPress: () => move(item, 1, "Moved to tomorrow"),
          },
        }),
      },
    };
  };
}
