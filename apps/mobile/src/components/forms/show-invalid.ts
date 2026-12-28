import { actionToast } from "../action-toast";

/**
 * Says what a schema refused. `labels` names the field for each input; its message goes under that
 * field, and one about several fields goes above the form's button.
 */
export function showInvalid(
  error: { issues: readonly { message: string; path: readonly PropertyKey[] }[] },
  labels: Readonly<Record<string, string>>,
  fallback: string,
) {
  const [issue] = error.issues;
  const field = issue?.path.map(String).join(".") ?? "";
  actionToast(issue?.message ?? fallback).field(labels[field]);
}
