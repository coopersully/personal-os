import { ApiClientError } from "@personal-os/api-client";
import type { Goal, Motive, UpdateGoalInput, UpdateMotiveInput } from "@personal-os/domain";
export type PersonalDraft = {
  title: string;
  detail: string;
  targetDate: string;
  progress: string;
  active: boolean;
};
export function personalDraft(record?: Goal | Motive): PersonalDraft {
  return {
    title: record?.title ?? "",
    detail: record ? (("progress" in record ? record.description : record.detail) ?? "") : "",
    targetDate: record && "progress" in record ? (record.targetDate ?? "") : "",
    progress: record && "progress" in record ? String(record.progress) : "0",
    active: record ? ("progress" in record ? record.status !== "paused" : record.isActive) : true,
  };
}
export function goalChanges(draft: PersonalDraft, initial?: Goal): UpdateGoalInput {
  const next = {
    title: draft.title.trim(),
    description: draft.detail.trim() || null,
    targetDate: draft.targetDate || null,
    progress: Number(draft.progress),
    status:
      initial &&
      Number(draft.progress) === initial.progress &&
      draft.active === (initial.status !== "paused")
        ? initial.status
        : Number(draft.progress) === 100
          ? ("completed" as const)
          : draft.active
            ? ("active" as const)
            : ("paused" as const),
  };
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => !initial || initial[key as keyof Goal] !== value),
  );
}
export function motiveChanges(draft: PersonalDraft, initial?: Motive): UpdateMotiveInput {
  const next = {
    title: draft.title.trim(),
    detail: draft.detail.trim() || null,
    isActive: draft.active,
  };
  return Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) => !initial || initial[key as keyof Motive] !== value,
    ),
  );
}
/** Why nothing was saved: the field to correct, the server's own reason, or the connection. */
export function failureReason(error: unknown): string {
  // A draft the contract refuses carries its issues; its own message is their JSON.
  if (error instanceof Error && "issues" in error) {
    const [issue] = error.issues as { message: string }[];
    if (issue) return issue.message;
  }
  if (error instanceof ApiClientError && error.status < 500) return error.message;
  return "Check your connection and try again.";
}
