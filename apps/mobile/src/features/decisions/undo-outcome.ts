import type { UndoOutcome } from "../../components/action-toast";

/** How a refused Undo reads: changed since, not allowed, or unknown. */
export function undoOutcome(error: unknown): UndoOutcome {
  const status =
    typeof error === "object" && error !== null && "status" in error ? error.status : null;
  if (status === 409) return "changed";
  if (status === 403) return "refused";
  return "failed";
}
