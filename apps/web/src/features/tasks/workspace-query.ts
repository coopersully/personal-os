import { canonicalWorkspaceParams, workspacePath, workspaceViews } from "@personal-os/domain";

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
  if (!view) return false;
  if (workspaceViews.some((value) => value === view)) return true;
  // A legacy shortcut may still be in the URL before the route redirect.
  const canonical = canonicalWorkspaceParams(new URLSearchParams({ view })).get("view");
  return workspaceViews.some((value) => value === canonical);
}
