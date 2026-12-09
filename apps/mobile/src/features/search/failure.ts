import type { SearchableWorkspace } from "@personal-os/domain";

export const nameList = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");

/**
 * The one Sonner error for a finished pass. A denied workspace is named apart from a failed one:
 * the account may not search it, so retrying is not offered for it. Other groups keep their results.
 */
export function searchFailureMessage(
  failed: readonly { workspace: SearchableWorkspace; answered: boolean; denied: boolean }[],
) {
  const retryable = failed.filter((slot) => !slot.denied);
  const denied = failed.filter((slot) => slot.denied);
  const parts: string[] = [];
  if (retryable.length) {
    const advice = retryable.every((slot) => slot.answered)
      ? "Try again shortly."
      : "Check your connection and try again.";
    parts.push(`Couldn’t search ${nameList(retryable.map((slot) => slot.workspace))}. ${advice}`);
  }
  if (denied.length)
    parts.push(
      `This account doesn’t have access to search ${nameList(denied.map((slot) => slot.workspace))}.`,
    );
  return parts.join(" ");
}
