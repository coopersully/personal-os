import { useQuery } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { Share } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Action, Section, SectionNote } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { dayAndTime, relativeTime } from "../../components/when";
import { useAuth } from "../auth/context";

/**
 * "Add the Calendar agent": one message to share with the person's Claude or Codex, the agent
 * once it registers, and the events it added from Mail with Undo. Mirrors Mail's agent section.
 */
export function CalendarAgentScreen() {
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const setup = useQuery({
    queryKey: ["calendar", owner, "agent-hosts"],
    queryFn: () => api.getCalendarAgentSetup(),
    enabled: !!owner,
  });
  const added = useQuery({
    queryKey: ["calendar", owner, "agent-events"],
    queryFn: () => api.listCalendarAgentEvents(),
    enabled: !!owner,
  });
  const connected = setup.data?.schedules.some((s) => s.state === "active") ?? false;
  const disconnect = (id: string, version: number) => {
    const toast = actionToast("Disconnecting Calendar agent…").loading();
    void api
      .cancelCalendarAgent(id, version)
      .then(async () => {
        await setup.refetch();
        actionToast("Calendar agent disconnected").success({ id: toast });
      })
      .catch(() =>
        actionToast("Couldn’t disconnect this agent").error({
          id: toast,
          description: "Refresh and try again.",
        }),
      );
  };
  const undo = (id: string, title: string) => {
    const toast = actionToast("Undoing…").loading();
    void api
      .undoCalendarAgentEvent(id)
      .then(async () => {
        await added.refetch();
        actionToast(`Removed ${title}`).success({ id: toast });
      })
      .catch(() =>
        actionToast("Couldn’t undo").error({ id: toast, description: "Try again in a moment." }),
      );
  };
  return (
    <Screen refreshScope={["calendar"]}>
      <Stack.Screen options={{ title: "Calendar agent" }} />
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
                ? "Your Calendar agent is connected. Each hour it adds events Mail shows an agreed time for, and asks about clashes."
                : "Start a dedicated Calendar chat with your agent and give it this message. It adds events only when Mail shows an agreed or given time, and asks before anything reaches other people."}
            </SectionNote>
            <Action
              label="Share Calendar setup message"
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
      {!!added.data?.events.length && (
        <Section title="Added for you">
          {added.data.events.map((event) => (
            <SectionNote key={event.id}>
              {event.title} · {dayAndTime(event.startsAt)} ·{" "}
              {event.status === "undone" ? "Undone" : event.evidence.summary}
            </SectionNote>
          ))}
          {added.data.events
            .filter((event) => event.status === "added")
            .map((event) => (
              <Action
                key={`undo-${event.id}`}
                label={`Undo ${event.title}`}
                onPress={() => undo(event.id, event.title)}
              />
            ))}
        </Section>
      )}
    </Screen>
  );
}
