import type { SharedProject, Task } from "@personal-os/domain";
import { SectionNote } from "../../components/forms/section-content";
import { useAuth } from "../auth/context";
import { useTaskAction, useTaskApi } from "../tasks/data";
import { SearchableChoice } from "../tasks/searchable-choice";
import { Section } from "../tasks/ui";

/** "Me" for the person, a member's display name otherwise. */
export function personLabel(
  project: SharedProject,
  userId: string | null | undefined,
  me?: string,
) {
  if (!userId) return null;
  if (userId === me) return "Me";
  return project.members.find((member) => member.userId === userId)?.displayName ?? "Someone";
}

/**
 * Assigning is the one edit control sharing adds to a task: the shared select list of members,
 * with No one at the top. Each assignment ends in one toast with Undo. Under it, who added and
 * who completed the task, which every member can see.
 */
export function SharedTaskSection({
  task,
  project,
  disabled,
  onChange,
  onError,
}: {
  task: Task;
  project: SharedProject;
  disabled: boolean;
  onChange: (task: Task) => void;
  onError: (error: unknown) => void;
}) {
  const api = useTaskApi();
  const action = useTaskAction();
  const me = useAuth().state.user?.id;
  const previous = task.assigneeUserId ?? null;
  const assign = (value: string) => {
    const next = value || null;
    if (next === previous) return;
    void action.run(
      next ? "Assigning…" : "Unassigning…",
      () => api.assignTask(task.id, { assigneeUserId: next, expectedRevision: task.revision }),
      onChange,
      onError,
      (updated) => ({
        message: updated.assigneeUserId
          ? updated.assigneeUserId === me
            ? "Assigned to you"
            : `Assigned to ${personLabel(project, updated.assigneeUserId, me)}`
          : "Unassigned",
      }),
      (updated) =>
        api
          .assignTask(updated.id, { assigneeUserId: previous, expectedRevision: updated.revision })
          .then(onChange),
    );
  };
  const added = personLabel(project, task.createdByUserId, me);
  const completed =
    task.lifecycle === "completed" ? personLabel(project, task.completedByUserId, me) : null;
  const credits = [
    added ? `Added by ${added === "Me" ? "you" : added}` : null,
    completed ? `Completed by ${completed === "Me" ? "you" : completed}` : null,
  ].filter(Boolean);
  return (
    <Section title={`Shared in ${project.name}`}>
      <SearchableChoice
        icon="people"
        label="Assigned to"
        value={previous ?? ""}
        disabled={disabled || action.pending}
        options={[
          { value: "", label: "No one" },
          ...project.members.map((member) => ({
            value: member.userId,
            label: member.userId === me ? `${member.displayName} (you)` : member.displayName,
          })),
        ]}
        onChange={assign}
      />
      {credits.length > 0 && <SectionNote>{credits.join(" · ")}</SectionNote>}
    </Section>
  );
}
