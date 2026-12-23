import {
  type TaskTemplate,
  type TaskTemplateItem,
  type TaskTemplateUndo,
  templateTaskDue,
} from "@personal-os/domain";
import { formatTargetDate, itemCount } from "./presentation";

export const templateTaskCount = (template: TaskTemplate) =>
  itemCount(template.tasks.length, "task");

/** When a task will be due, or how far it sits from the date still to be chosen. */
export function templateItemDue(
  item: TaskTemplateItem,
  anchor: TaskTemplate["anchor"],
  date: string | null,
  timeZone: string,
) {
  const due = templateTaskDue(item, date, timeZone);
  if (due) return formatTargetDate(due.date);
  if (item.dueInDays === null || !anchor) return "No due date";
  const base = anchor === "end" ? "finish date" : "start date";
  if (item.dueInDays === 0) return `On the ${base}`;
  const days = Math.abs(item.dueInDays);
  return `${days} ${days === 1 ? "day" : "days"} ${item.dueInDays < 0 ? "before" : "after"} the ${base}`;
}

/** Undo never takes work back, so it says what it left. */
export function undoneMessage(undo: TaskTemplateUndo) {
  if (undo.projectRemoved) return "Project removed";
  if (!undo.keptTasks) return "Project kept because it changed. Its template tasks were removed";
  return `Project kept with ${undo.keptTasks} ${undo.keptTasks === 1 ? "task" : "tasks"} you changed or added`;
}
