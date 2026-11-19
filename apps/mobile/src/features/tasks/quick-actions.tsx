import type { TaskWorkspaceItem } from "@personal-os/domain";
import type { ReactNode } from "react";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { useAuth } from "../auth/context";
import { actWithUndo, type ItemAction, isOpen, useTaskAction, useTaskApi } from "./data";
import { type DueShortcut, relativeDueDate } from "./due-date";
import { confirm } from "./ui";

/** Shared record operations keep Today and Tasks on the same revisions and feedback path. */
export function TaskQuickActions({
  item,
  children,
  onSelect,
  disabled = false,
}: {
  item: TaskWorkspaceItem;
  children: (onLongPress?: () => void) => ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
}) {
  const api = useTaskApi();
  const action = useTaskAction();
  const { state } = useAuth();
  const timezone = state.user?.planningTimezone;
  const blocked = disabled || action.pending;
  const perform = (operation: ItemAction) => {
    const execute = () =>
      void action.run(
        "Updating…",
        () => actWithUndo(api, item, operation),
        undefined,
        undefined,
        undefined,
        (receipt) => receipt.undo(),
      );
    if (operation === "trash")
      confirm(
        "Move to Trash?",
        `You can restore “${item.record.title}” from Trash.`,
        execute,
        true,
      );
    else if (operation === "cancel")
      confirm(
        "Cancel task?",
        `Cancel “${item.record.title}”? You can reopen it later.`,
        execute,
        true,
      );
    else execute();
  };
  const defer = (shortcut: DueShortcut) => {
    if (!timezone || item.readOnly || item.deletedAt || !isOpen(item)) return;
    void action.run("Deferring…", () => {
      const dueAt = relativeDueDate(shortcut, timezone);
      return item.kind === "task"
        ? api.updateTask(item.record.id, { dueAt, expectedRevision: item.record.revision })
        : api.updateReminder(item.record.id, { dueAt, expectedUpdatedAt: item.record.updatedAt });
    });
  };
  const actions: RowAction[] = [];
  if (onSelect)
    actions.push({
      id: "select",
      label: "Select",
      icon: "save",
      onPress: onSelect,
      disabled: blocked,
    });
  if (!item.readOnly) {
    if (item.deletedAt)
      actions.push({
        id: "restore",
        label: "Restore",
        icon: "history",
        onPress: () => perform("restore"),
        disabled: blocked,
      });
    else {
      actions.push({
        id: "complete",
        label: isOpen(item) ? "Complete" : "Reopen",
        icon: "save",
        onPress: () => perform(isOpen(item) ? "complete" : "reopen"),
        disabled: blocked,
      });
      if (isOpen(item)) {
        for (const [shortcut, label] of [
          ["hour", "Defer 1 hour"],
          ["tomorrow", "Defer to tomorrow"],
          ["week", "Defer 1 week"],
        ] as const)
          actions.push({
            id: shortcut,
            label,
            icon: "clock",
            disabled: blocked || !timezone,
            onPress: () => defer(shortcut),
          });
        if (item.kind === "task")
          actions.push({
            id: "cancel",
            label: "Cancel task",
            icon: "cancel",
            destructive: true,
            disabled: blocked,
            onPress: () => perform("cancel"),
          });
      }
      actions.push({
        id: "trash",
        label: "Move to Trash",
        icon: "trash",
        destructive: true,
        disabled: blocked,
        onPress: () => perform("trash"),
      });
    }
  }
  return (
    <RowActions label={`Actions for ${item.record.title}`} actions={actions}>
      {children}
    </RowActions>
  );
}
