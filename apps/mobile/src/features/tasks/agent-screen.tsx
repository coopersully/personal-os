import type { TasksAgentItem } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { Share, Text } from "react-native";
import { actionToast, type UndoOutcome } from "../../components/action-toast";
import { Action, Section, SectionNote } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { relativeTime } from "../../components/when";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";

function day(value: string, timeZone: string | null) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: timeZone ?? undefined,
  }).format(new Date(value));
}

/** The one yes/no question a waiting card asks. */
export function tasksAgentQuestion(item: TasksAgentItem) {
  if (item.action === "add") return `Add “${item.title}”?`;
  if (item.action === "reschedule" && item.dueAt)
    return `Move “${item.title}” to ${day(item.dueAt, item.timezone)}?`;
  return `Drop “${item.title}”?`;
}

const answered: Record<TasksAgentItem["action"], { yes: string; no: string }> = {
  add: { yes: "Task added", no: "Skipped" },
  complete: { yes: "Done", no: "Kept" },
  drop: { yes: "Task dropped", no: "Kept as it is" },
  reschedule: { yes: "Due date moved", no: "Kept as it is" },
};

/** How a refused Undo reads: changed since, not allowed, or unknown. */
export function undoOutcome(error: unknown): UndoOutcome {
  const status =
    typeof error === "object" && error !== null && "status" in error ? error.status : null;
  if (status === 409) return "changed";
  if (status === 403) return "refused";
  return "failed";
}

/**
 * "Add the Tasks agent": one message to share with the person's Claude or Codex, the agent once it
 * registers, its waiting cards as one decision stack, and the tasks it closed on evidence with
 * Undo. Every result is one Sonner toast.
 */
export function TasksAgentScreen() {
  const t = useTheme();
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const setup = useQuery({
    queryKey: ["tasks-agent", owner, "hosts"],
    queryFn: () => api.getTasksAgentSetup(),
    enabled: !!owner,
  });
  const items = useQuery({
    queryKey: ["tasks-agent", owner, "items"],
    queryFn: () => api.listTasksAgentItems(),
    enabled: !!owner,
  });
  const connected = setup.data?.schedules.some((s) => s.state === "active") ?? false;
  const all = items.data?.items ?? [];
  const waiting = all.filter((item) => item.status === "pending");
  const closed = all.filter((item) => item.kind === "close_out");

  const disconnect = (id: string, version: number) => {
    const toast = actionToast("Disconnecting Tasks agent…").loading();
    void api
      .cancelTasksAgent(id, version)
      .then(async () => {
        await setup.refetch();
        actionToast("Tasks agent disconnected").success({ id: toast });
      })
      .catch(() =>
        actionToast("Couldn’t disconnect this agent").error({
          id: toast,
          description: "Refresh and try again.",
        }),
      );
  };
  const reopen = (item: TasksAgentItem) => {
    const toast = actionToast("Reopening…").loading();
    void api
      .undoTasksAgentItem(item.id)
      .then(async () => {
        await items.refetch();
        actionToast(`Reopened ${item.title}`).success({ id: toast });
      })
      .catch(() =>
        actionToast("Couldn’t reopen").error({
          id: toast,
          description: "It may have changed. Refresh and try again.",
        }),
      );
  };

  const decisions = waiting.map((item): StackDecision & { item: TasksAgentItem } => ({
    key: `${item.id}:${item.revision}`,
    workspace: "tasks",
    question: tasksAgentQuestion(item),
    detail: item.action === "add" && item.dueAt ? `Due ${day(item.dueAt, item.timezone)}` : null,
    reason: item.action === "add" ? item.evidence?.summary : item.reason,
    noLabel: item.action === "add" ? "Skip" : "Keep",
    item,
  }));
  async function decide(
    { item }: { item: TasksAgentItem },
    side: DecisionSide,
  ): Promise<DecisionResult> {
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
  }

  return (
    <Screen refreshScope={["tasks-agent", "tasks"]}>
      <Stack.Screen options={{ title: "Tasks agent" }} />
      <Section title="Your agent">
        {setup.data ? (
          <>
            {setup.data.schedules.map((s) => (
              <SectionNote key={s.id}>
                {s.label} ·{" "}
                {s.lastObservedAt
                  ? `Last check ${relativeTime(s.lastObservedAt)}`
                  : "Awaiting first check"}{" "}
                · {s.state}
              </SectionNote>
            ))}
            {setup.data.schedules
              .filter((s) => s.state === "active")
              .map((s) => (
                <Action
                  key={`cancel-${s.id}`}
                  label="Disconnect this agent"
                  onPress={() => disconnect(s.id, s.version)}
                />
              ))}
            <SectionNote>
              {connected
                ? "Your Tasks agent is connected. Each hour it offers to-dos it finds in Mail, closes tasks that are clearly done, and asks about stale ones."
                : "Start a dedicated Tasks chat with your agent and give it this message. It offers to-dos from Mail as yes/no cards and closes a task by itself only when a record shows it’s done, with Undo."}
            </SectionNote>
            <Action
              label="Share Tasks setup message"
              onPress={() => {
                const message = setup.data?.bootstrap;
                if (message)
                  void Share.share({ message }).catch(() =>
                    actionToast("Couldn’t share the message").error("Try again in a moment."),
                  );
              }}
            />
          </>
        ) : setup.isPending ? (
          <Placeholder label="Loading agent setup" />
        ) : (
          <Action label="Retry agent setup" onPress={() => void setup.refetch()} />
        )}
      </Section>
      {items.isError && (
        <Section title="Decisions">
          <Action label="Retry decisions" onPress={() => void items.refetch()} />
        </Section>
      )}
      {decisions.length > 0 && (
        <Section title="Decisions">
          <DecisionStack decisions={decisions} decide={decide} />
        </Section>
      )}
      {closed.length > 0 && (
        <Section title="Closed for you">
          {closed.map((item) => (
            <SectionNote key={item.id}>
              {item.title} ·{" "}
              {item.status === "undone" ? "Reopened" : (item.evidence?.summary ?? "Done")}
            </SectionNote>
          ))}
          {closed
            .filter((item) => item.status === "closed")
            .map((item) => (
              <Action
                key={`undo-${item.id}`}
                label={`Undo ${item.title}`}
                onPress={() => reopen(item)}
              />
            ))}
        </Section>
      )}
      {items.isSuccess && !decisions.length && !closed.length && connected && (
        <Text style={{ color: t.secondary, padding: 8 }}>Nothing waiting.</Text>
      )}
    </Screen>
  );
}
