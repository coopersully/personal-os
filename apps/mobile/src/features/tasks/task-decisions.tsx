import type { HabitList, TasksAgentItem } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../auth/context";
import { offeredWeek } from "../decisions/decision-picture-logic";
import { DayPicture, ThingPicture, WeekPicture, WhenPicture } from "../decisions/decision-pictures";
import { DecisionStack, decideOwn, type OwnDecision } from "../decisions/decision-stack";
import { undoOutcome } from "../decisions/undo-outcome";
import { useInviteDecisions } from "../sharing/invites";
import { refreshTaskReads, useTaskApi } from "./data";
import { useHabits } from "./habit-data";
import { suggestionCopy } from "./habit-logic";
import { SectionTitle } from "./page-parts";

function day(value: string, timeZone: string | null) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: timeZone ?? undefined,
  }).format(new Date(value));
}

/** The one question a waiting card asks, and what each answer does to the task. */
export function tasksAgentAsk(item: TasksAgentItem) {
  const title = `“${item.title}”`;
  if (item.action === "add")
    return { question: `Add ${title} to your tasks?`, yesLabel: "Add task", noLabel: "Don’t add" };
  if (item.action === "reschedule" && item.dueAt)
    return {
      question: `Move ${title} to ${day(item.dueAt, item.timezone)}?`,
      yesLabel: `Move to ${monthDay(item.dueAt, item.timezone)}`,
      noLabel: "Keep its date",
      effect: "The task stays either way. Only its due date changes.",
    };
  return {
    question: `Remove ${title} from your tasks?`,
    yesLabel: "Remove task",
    noLabel: "Keep task",
    effect: "Removing it marks the task cancelled. Keeping it changes nothing.",
    destructive: true,
  };
}
export const tasksAgentQuestion = (item: TasksAgentItem) => tasksAgentAsk(item).question;

const monthDay = (value: string, timeZone: string | null) =>
  new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: timeZone ?? undefined,
  }).format(new Date(value));

const answered: Record<TasksAgentItem["action"], { yes: string; no: string }> = {
  add: { yes: "Task added", no: "Task not added" },
  complete: { yes: "Done", no: "Kept" },
  drop: { yes: "Task removed", no: "Task kept" },
  reschedule: { yes: "Due date moved", no: "Due date kept" },
};

/** What the Tasks agent found, closed and asks about. */
export function useTasksAgentItems() {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: ["tasks-agent", owner, "items"],
    queryFn: () => session.api().listTasksAgentItems(),
    enabled: !!owner,
    meta: { scopedReadFeedback: true },
  });
}

const actionIcon = {
  add: "add",
  complete: "check",
  drop: "trash",
  reschedule: "calendar",
} as const;

function agentPicture(item: TasksAgentItem) {
  if (item.dueAt && item.action !== "drop")
    return (
      <DayPicture
        at={item.dueAt}
        timeZone={item.timezone ?? "UTC"}
        workspace="tasks"
        title={item.title}
        sub={item.action === "add" ? "Found in Mail" : "Its new day"}
      />
    );
  return <ThingPicture icon={actionIcon[item.action]} workspace="tasks" title={item.title} />;
}

/** The agent's waiting questions: a task found in Mail, or an old one to move or drop. */
export function useAgentDecisions(items: ReturnType<typeof useTasksAgentItems>): OwnDecision[] {
  const api = useTaskApi();
  return (items.data?.items ?? [])
    .filter((item) => item.status === "pending")
    .map((item) => ({
      key: `${item.id}:${item.revision}`,
      workspace: "tasks",
      ...tasksAgentAsk(item),
      picture: agentPicture(item),
      detail: item.action === "add" && item.dueAt ? `Due ${day(item.dueAt, item.timezone)}` : null,
      reason: item.action === "add" ? item.evidence?.summary : item.reason,
      decide: async (side) => {
        const { outcome } = await api.answerTasksAgentItem(item.id, {
          answer: side,
          expectedRevision: item.revision,
        });
        await items.refetch();
        if (outcome === "stale") return { outcome: "stale" };
        return {
          outcome: "applied",
          title: answered[item.action][side],
          undo: async () => {
            try {
              await api.undoTasksAgentItem(item.id);
              return "undone";
            } catch (error) {
              return undoOutcome(error);
            } finally {
              await items.refetch();
            }
          },
        };
      },
    }));
}

/** A free slot for a habit that is behind its own target, at most one for each. */
export function useHabitDecisions(data: HabitList | undefined): OwnDecision[] {
  const api = useTaskApi();
  const client = useQueryClient();
  return (data?.suggestions ?? []).map((suggestion) => {
    const { habitId, weekStart, evidence, startsAt } = suggestion;
    const { question, detail } = suggestionCopy(suggestion);
    const days = offeredWeek(
      suggestion,
      data?.habits.find((habit) => habit.id === habitId),
    );
    return {
      key: `habit:${habitId}:${weekStart}:${startsAt}`,
      workspace: "tasks",
      question,
      reason: detail,
      yesLabel: "Add it",
      noLabel: "Skip this week",
      picture: days ? (
        <WeekPicture days={days} />
      ) : (
        <WhenPicture
          at={startsAt}
          endsAt={suggestion.endsAt}
          timeZone={suggestion.timeZone}
          workspace="tasks"
          title={suggestion.name}
        />
      ),
      decide: async (side) => {
        try {
          await api.answerHabitSuggestion(habitId, {
            weekStart,
            evidence,
            startsAt,
            answer: side === "yes" ? "accepted" : "dismissed",
          });
        } catch (error) {
          if ((error as { status?: number }).status !== 409) throw error;
          void refreshTaskReads(client);
          return { outcome: "stale" };
        }
        void refreshTaskReads(client);
        return {
          outcome: "applied",
          title: side === "yes" ? "Added to your tasks" : "Skipped for this week",
          undo: async () => {
            await api.undoHabitSuggestion(habitId, weekStart);
            await refreshTaskReads(client);
            return "undone";
          },
        };
      },
    };
  });
}

/**
 * Everything Tasks asks, in one stack on its main page: invites from friends, what the agent found
 * or closed, then a time for a habit that is behind. Nothing shows when nothing waits.
 */
export function TasksDecisions() {
  const invites = useInviteDecisions();
  const agent = useAgentDecisions(useTasksAgentItems());
  const habits = useHabitDecisions(useHabits({ optional: true }).data);
  const decisions = [...invites, ...agent, ...habits];
  return (
    <>
      {decisions.length > 0 && <SectionTitle title="Decisions" />}
      {/* Kept while empty, so the last answer's Undo still works. */}
      <DecisionStack decisions={decisions} decide={decideOwn} />
    </>
  );
}
