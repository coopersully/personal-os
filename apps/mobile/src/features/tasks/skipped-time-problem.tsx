import { useEffect } from "react";
import { actionToast } from "../../components/action-toast";
import { FieldProblem } from "../../components/feedback-places";
import { fieldProblem } from "../../components/feedback-store";

/** The same correction applies to a clock in a title and a browser date/time field. */
export function SkippedTimeProblem({ label }: { label: string }) {
  useEffect(() => {
    // Editing any field clears standard feedback. Keep this problem while the minute is invalid.
    if (fieldProblem(label)) return;
    actionToast("The clock skips that time on this date. Choose a different time.").field(label);
  });
  return <FieldProblem label={label} />;
}
