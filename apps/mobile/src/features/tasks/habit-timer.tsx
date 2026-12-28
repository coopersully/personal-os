import type { TrackerSession } from "@personal-os/api-client";
import type { TrackedHabit } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Actions } from "../../components/forms/form-rows";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { formatFocusClock } from "./clock";
import { useTaskAction, useTaskApi } from "./data";
import { useHabitTimers } from "./habit-data";
import { canTime, dayMinutes, parseAmount, sessionMinutes } from "./habit-logic";
import { Action, confirm, Field, Section, State } from "./ui";

const STATUS_COPY: Record<TrackerSession["status"], string> = {
  running: "Timer running",
  paused: "Timer paused",
  stopped: "Timer stopped. Nothing is logged yet.",
};

/** Times one session of a minutes habit. Stopping asks; only Log records it. */
export function HabitTimer({ habit }: { habit: TrackedHabit }) {
  const api = useTaskApi();
  const { state } = useAuth();
  const action = useTaskAction();
  const query = useHabitTimers(canTime(habit));
  // One id for the next session, so a retried start never opens a second one.
  const [nextId, setNextId] = useState(randomUUID);
  if (!canTime(habit)) return null;
  // Another device may have moved the session, so a refused step shows where it really stands.
  const reread = () => void query.refetch();
  if (!query.data) {
    if (!query.isError) return null;
    return (
      <Section title="Timer">
        <State loading={false} retry={reread} />
      </Section>
    );
  }
  const sessions = query.data.sessions.filter((item) => item.trackerId === habit.trackerId);
  const open = sessions.find((item) => item.status !== "stopped");
  const move = (step: "pause" | "resume" | "stop", loading: string) => {
    if (!open) return;
    void action.run(
      loading,
      () => api.moveTrackerSession(open.id, step, open.revision),
      undefined,
      reread,
      ({ session }) => ({ message: STATUS_COPY[session.status] }),
    );
  };
  return (
    <Section title="Timer">
      {sessions
        .filter((item) => item.status === "stopped")
        .map((session) => (
          <StoppedSession key={session.id} habit={habit} session={session} reread={reread} />
        ))}
      {open ? (
        <View>
          <Elapsed session={open} readAt={query.dataUpdatedAt} />
          <Actions>
            {open.status === "running" ? (
              <Action
                label="Pause"
                disabled={action.pending}
                onPress={() => move("pause", "Pausing…")}
              />
            ) : (
              <Action
                label="Resume"
                disabled={action.pending}
                onPress={() => move("resume", "Resuming…")}
              />
            )}
            <Action
              label="Stop"
              disabled={action.pending}
              onPress={() => move("stop", "Stopping…")}
            />
          </Actions>
        </View>
      ) : (
        <Actions>
          <Action
            label="Start timer"
            disabled={action.pending}
            onPress={() =>
              void action.run(
                "Starting…",
                () =>
                  api.startTrackerSession({
                    id: nextId,
                    trackerId: habit.trackerId,
                    timeZone: state.user?.planningTimezone ?? "UTC",
                  }),
                () => setNextId(randomUUID()),
                reread,
                ({ session }) => ({ message: STATUS_COPY[session.status] }),
              )
            }
          />
        </Actions>
      )}
    </Section>
  );
}

/** The server owns the time. This only counts on from its last answer while the timer runs. */
function Elapsed({ session, readAt }: { session: TrackerSession; readAt: number }) {
  const t = useTheme();
  const running = session.status === "running";
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [running]);
  const elapsed = session.activeMs + (running ? Math.max(0, now - readAt) : 0);
  return (
    <View
      accessible
      accessibilityLabel={`${running ? "Running" : "Paused"}, ${Math.floor(elapsed / 60_000)} minutes`}
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.md,
      }}
    >
      <Text
        style={{ color: t.ink, fontSize: 28, fontWeight: "600", fontVariant: ["tabular-nums"] }}
      >
        {formatFocusClock(elapsed)}
      </Text>
      {!running && <Text style={{ color: t.secondary, fontSize: 15 }}>Paused</Text>}
    </View>
  );
}

function StoppedSession({
  habit,
  session,
  reread,
}: {
  habit: TrackedHabit;
  session: TrackerSession;
  reread: () => void;
}) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  const [amount, setAmount] = useState(String(sessionMinutes(session)));
  const parsed = parseAmount(amount);
  const minutes = parsed !== null && parsed <= dayMinutes ? parsed : null;
  const unit = minutes === 1 ? "minute" : "minutes";
  return (
    <View style={{ paddingTop: spacing.md }}>
      <Text style={{ color: t.ink, fontSize: 17, paddingHorizontal: spacing.lg }}>
        {minutes === null ? "How many minutes?" : `Log ${minutes} ${unit}?`}
      </Text>
      <Field
        label="Minutes"
        keyboardType="numeric"
        value={amount}
        onChangeText={setAmount}
        maxLength={8}
      />
      <Actions>
        <Action
          label="Discard"
          disabled={action.pending}
          onPress={() =>
            confirm(
              "Discard this session?",
              "Nothing will be logged. This can’t be undone.",
              () =>
                void action.run(
                  "Discarding…",
                  () => api.discardTrackerSession(session.id),
                  undefined,
                  reread,
                  () => ({ message: "Session discarded" }),
                ),
              true,
            )
          }
        />
        <Action
          label="Log"
          accessibilityLabel={minutes === null ? "Log" : `Log ${minutes} ${unit}`}
          disabled={action.pending || minutes === null}
          onPress={() => {
            if (minutes === null) return;
            // The number on screen is the number logged, not the unrounded time behind it.
            void action.run(
              "Logging…",
              () =>
                api.confirmTrackerSession(session.id, {
                  confirmationRevision: 1,
                  correctedMinutes: minutes,
                }),
              undefined,
              reread,
              () => ({ message: `${minutes} ${unit} of ${habit.name} logged` }),
              ({ observation }) =>
                api.trashObservation({
                  id: observation.id,
                  requestId: randomUUID(),
                  expectedRevision: observation.revision,
                }),
            );
          }}
        />
      </Actions>
    </View>
  );
}
