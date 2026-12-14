import { workspacePath } from "@personal-os/domain";

export {
  canonicalWorkspaceParams,
  workspaceFilterKeys,
  workspacePath,
  workspaceQuery,
  workspaceViews,
} from "@personal-os/domain";

export function withWorkspaceOption(
  params: URLSearchParams,
  key: string,
  value: string,
  defaultValue = "",
) {
  const next = new URLSearchParams(params);
  next.delete("task");
  next.delete("reminder");
  if (!value || value === defaultValue) next.delete(key);
  else next.set(key, value);
  return workspacePath(next);
}

export function isTaskResultView(view: string | null | undefined) {
  return !!view && view !== "lists" && view !== "projects";
}
