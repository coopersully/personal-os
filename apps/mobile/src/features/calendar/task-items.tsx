import type { TaskWorkspaceItem } from "@personal-os/domain";
import { router } from "expo-router";
import { View } from "react-native";
import { spacing } from "../../theme";
import { useTaskAction, useTaskApi } from "../tasks/data";
import { useItemActions } from "../tasks/item-actions";
import { actWithUndo, isOpen, itemKey } from "../tasks/logic";
import { useTaskCompletion } from "../tasks/task-completion";
import { TaskRow } from "../tasks/task-row";
import { SectionTitle } from "./ui";

/**
 * Completes or reopens a task or reminder shown in Calendar. Tasks own the record: one Task
 * completes through the shared Tasks completion contract and every other change through the
 * same revision-guarded action Tasks uses, each with its Sonner toast and Undo.
 */
export function useCalendarTaskActions() {
  const api = useTaskApi();
  const completion = useTaskCompletion({ origin: { view: "tasks" } });
  const action = useTaskAction();
  const toggle = (item: TaskWorkspaceItem) => {
    const done = !isOpen(item);
    if (!done && item.kind === "task") {
      void completion.complete(item.record);
      return;
    }
    const operation = done ? "reopen" : "complete";
    void action.run(
      done ? "Reopening…" : "Completing…",
      () => actWithUndo(api, item, operation),
      undefined,
      undefined,
      () => ({
        message: `${item.kind === "task" ? "Task" : "Reminder"} ${done ? "reopened" : "completed"}`,
      }),
      (receipt) => receipt.undo(),
    );
  };
  return { pending: completion.pending || action.pending, toggle };
}

/** Opens the same record in the Tasks editor. */
export function openTaskItem(item: TaskWorkspaceItem) {
  router.push({
    pathname: "/task-editor",
    params: {
      id: item.record.id,
      kind: item.kind,
      readOnly: item.readOnly ? "1" : "0",
      deleted: item.deletedAt ? "1" : "0",
    },
  });
}

/** One day's dated tasks and reminders, drawn with the Tasks row. */
export function DayTaskItems({
  items,
  title = "Tasks and reminders",
}: {
  items: readonly TaskWorkspaceItem[];
  /** Null under a heading that already names the day. */
  title?: string | null;
}) {
  const actions = useCalendarTaskActions();
  const itemActions = useItemActions(actions.toggle, actions.pending);
  if (!items.length) return null;
  return (
    <View style={{ gap: spacing.sm }}>
      {!!title && <SectionTitle>{title}</SectionTitle>}
      <View>
        {items.map((item, index) => (
          <TaskRow
            key={itemKey(item)}
            item={item}
            marked={false}
            selecting={false}
            pending={actions.pending}
            first={index === 0}
            last={index === items.length - 1}
            onSelect={() => {}}
            onComplete={() => actions.toggle(item)}
            onOpen={() => openTaskItem(item)}
            {...itemActions(item)}
          />
        ))}
      </View>
    </View>
  );
}
