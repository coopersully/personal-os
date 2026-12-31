import { useQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { actionToast } from "../../components/action-toast";
import { Action, Section, SectionNote } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { Screen } from "../../components/screen";
import { dayAndTime, relativeTime } from "../../components/when";
import { inOwnApp } from "../../navigation/app-words";
import { useAuth } from "../auth/context";
import { turnOnPath } from "../settings/turn-on-path";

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
    const toast = actionToast(
      inOwnApp("calendar", "Disconnecting agent…", "Disconnecting Calendar agent…"),
    ).loading();
    void api
      .cancelCalendarAgent(id, version)
      .then(async () => {
        await setup.refetch();
        actionToast(
          inOwnApp("calendar", "Agent disconnected", "Calendar agent disconnected"),
        ).success({ id: toast });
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
      <Stack.Screen options={{ title: inOwnApp("calendar", "Agent", "Calendar agent") }} />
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
                ? `Your ${inOwnApp("calendar", "agent", "Calendar agent")} is connected. It adds events Mail shows an agreed time for, and asks about clashes.`
                : "Turn it on and it works in your own Claude or Codex. It adds events only when Mail shows an agreed or given time, and asks before anything reaches other people."}
            </SectionNote>
            <Action
              label={
                connected
                  ? "Change how often it runs"
                  : inOwnApp("calendar", "Turn on the agent", "Turn on the Calendar agent")
              }
              onPress={() => router.push(turnOnPath(["calendar"]))}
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
