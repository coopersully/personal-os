import { isConflict, type PersonalOsApiClient } from "@personal-os/api-client";
import type { CreateGoalInput, Goal } from "@personal-os/domain";
import { useRef } from "react";
import { SectionNote } from "../../components/forms/form-rows";
import { Action, Section } from "./controls";

/** Retry an uncertain create by its exact intent. A different draft needs a read first. */
export function useGoalCreation(onSaved: (goal: Goal) => void) {
  const intent = useRef<CreateGoalInput | null>(null);
  async function create(
    api: Pick<PersonalOsApiClient, "listGoals" | "createGoal">,
    input: CreateGoalInput,
  ) {
    if (intent.current && JSON.stringify(input) !== JSON.stringify(intent.current)) {
      const saved = (await api.listGoals()).find((goal) => goal.id === intent.current?.id);
      if (saved) {
        onSaved(saved);
        throw new Error("The first goal was saved. Review your latest changes.");
      }
    }
    intent.current = input;
    return api.createGoal(input);
  }
  return { intent, create };
}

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
