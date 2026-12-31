import type { TasksAgentItem } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { Text } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Action, Section, SectionNote } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { relativeTime } from "../../components/when";
import { inOwnApp } from "../../navigation/app-words";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { DecisionStack, decideOwn } from "../decisions/decision-stack";
import { turnOnPath } from "../settings/turn-on-path";
import { useAgentDecisions, useTasksAgentItems } from "./task-decisions";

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
  const items = useTasksAgentItems();
  const decisions = useAgentDecisions(items);
  const connected = setup.data?.schedules.some((s) => s.state === "active") ?? false;
  const all = items.data?.items ?? [];
  const closed = all.filter((item) => item.kind === "close_out");

  const disconnect = (id: string, version: number) => {
    const toast = actionToast(
      inOwnApp("tasks", "Disconnecting agent…", "Disconnecting Tasks agent…"),
    ).loading();
    void api
      .cancelTasksAgent(id, version)
      .then(async () => {
        await setup.refetch();
        actionToast(inOwnApp("tasks", "Agent disconnected", "Tasks agent disconnected")).success({
          id: toast,
        });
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

  return (
    <Screen refreshScope={["tasks-agent", "tasks"]}>
      <Stack.Screen options={{ title: inOwnApp("tasks", "Agent", "Tasks agent") }} />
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
                ? `Your ${inOwnApp("tasks", "agent", "Tasks agent")} is connected. It offers to-dos it finds in Mail, closes tasks that are clearly done, and asks about stale ones.`
                : "Turn it on and it works in your own Claude or Codex. It offers to-dos from Mail as yes/no cards and closes a task by itself only when a record shows it’s done, with Undo."}
            </SectionNote>
            <Action
              label={
                connected
                  ? "Change how often it runs"
                  : inOwnApp("tasks", "Turn on the agent", "Turn on the Tasks agent")
              }
              onPress={() => router.push(turnOnPath(["tasks"]))}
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
          <DecisionStack decisions={decisions} decide={decideOwn} />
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
