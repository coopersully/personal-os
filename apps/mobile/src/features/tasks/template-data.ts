import type { TaskTemplate, UpdateTaskTemplateInput } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useTaskAction, useTaskApi } from "./data";

/** Pass `optional` where templates are only an offer, so a failed read stays quiet. */
export function useTemplates({ enabled = true, optional = false } = {}) {
  const api = useTaskApi();
  return useQuery({
    queryKey: ["tasks", "templates"],
    enabled,
    queryFn: () => api.listTaskTemplates(),
    meta: optional ? { scopedReadFeedback: true } : undefined,
  });
}

export function useTemplateActions() {
  const api = useTaskApi();
  const action = useTaskAction();
  /** Changes the template itself. Projects already made from it stay as they are. */
  const change = (
    template: TaskTemplate,
    values: Omit<UpdateTaskTemplateInput, "expectedRevision">,
    before: Omit<UpdateTaskTemplateInput, "expectedRevision">,
    message: string,
    onDone?: () => void,
  ) =>
    action.run(
      "Saving…",
      () => api.updateTaskTemplate(template.id, { ...values, expectedRevision: template.revision }),
      onDone,
      undefined,
      () => ({ message }),
      (saved) =>
        api.updateTaskTemplate(template.id, { ...before, expectedRevision: saved.revision }),
    );
  return { pending: action.pending, run: action.run, change };
}
