import type { TaskList, TaskProject } from "@personal-os/domain";
import { useLooks } from "../appearance/data";
import { containerLook } from "../appearance/record-icon";
import type { Option } from "./ui";

/** A list or project as a choice, drawn with the icon and color the person gave it. */
export function useContainerOption() {
  const looks = useLooks();
  return (kind: "list" | "project", record: TaskList | TaskProject): Option => {
    const look = looks(kind === "list" ? "task_list" : "task_project", record.id);
    const { icon, color } = containerLook(kind, record, look);
    return { value: record.id, label: record.name, icon, ...(color ? { color } : {}) };
  };
}
