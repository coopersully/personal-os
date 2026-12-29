import { isConflict } from "@personal-os/api-client";
import type { Goal } from "@personal-os/domain";
import { SectionNote } from "../../components/forms/form-rows";
import { Action, Section } from "./controls";

/** Read for comparison only. The write revision changes only after an explicit choice. */
export async function conflictingGoal(
  error: unknown,
  id: string | undefined,
  list: () => Promise<Goal[]>,
) {
  if (!id || !isConflict(error)) return undefined;
  return (await list().catch(() => [])).find((goal) => goal.id === id);
}

export function GoalConflict({
  latest,
  review,
}: {
  latest: Goal;
  review: (goal: Goal, keep: boolean) => void;
}) {
  const { measure } = latest;
  return (
    <Section title="Latest saved goal">
      <SectionNote>
        {[
          latest.title,
          latest.description ?? "No description",
          latest.targetDate ?? "No target date",
          latest.status,
          `${latest.progress}%`,
          measure && `${measure.current} of ${measure.target} ${measure.unit ?? ""}`.trim(),
          latest.horizon,
          latest.priority && `${latest.priority} priority`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </SectionNote>
      <Action onPress={() => review(latest, false)}>Use saved version</Action>
      <Action onPress={() => review(latest, true)}>Review my edits</Action>
    </Section>
  );
}
