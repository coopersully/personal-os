import { Text, View } from "react-native";
import { Actions } from "../../components/forms/form-rows";
import { spacing, useTheme } from "../../theme";
import { formatFocusClock } from "./clock";
import { type TaskFocusPlan, type TaskFocusTimer, taskFocusPlanOptions } from "./task-focus";
import { Action, confirm, Section } from "./ui";

type Focus = {
  timer: TaskFocusTimer | null;
  snapshot: { breakMinutes: number | null } | null;
  otherTaskInFocus: boolean;
  start: (plan: TaskFocusPlan) => void;
  command: (kind: "pause" | "interrupt" | "resume" | "start-break" | "start-work" | "end") => void;
  replaceOther: () => void;
};

function phaseLabel(timer: TaskFocusTimer) {
  if (timer.status === "paused") return "Paused";
  if (timer.status === "interrupted") return "Interrupted";
  if (timer.status === "expired") return timer.phase === "work" ? "Time's up" : "Break's over";
  return timer.phase === "work" ? "Focusing" : "On a break";
}

/**
 * The quiet focus surface inside a task. Choosing a plan starts it; the clock is content, not
 * action feedback, so outcomes still go through Sonner. Nothing here completes the task.
 */
export function FocusPanel({
  focus,
  estimateMinutes,
  choosing,
  onChoose,
  disabled,
}: {
  focus: Focus;
  estimateMinutes: number | null;
  choosing: boolean;
  onChoose: (open: boolean) => void;
  disabled: boolean;
}) {
  const t = useTheme();
  const { timer } = focus;
  if (!timer && !choosing) return null;
  if (!timer) {
    const begin = (plan: TaskFocusPlan) => {
      const go = () => {
        if (focus.otherTaskInFocus) focus.replaceOther();
        focus.start(plan);
        onChoose(false);
      };
      if (focus.otherTaskInFocus)
        confirm("End your other focus?", "Another task is in focus on this device.", go);
      else go();
    };
    return (
      <Section title="Focus">
        {taskFocusPlanOptions(estimateMinutes).map((option) => (
          <Action
            key={option.id}
            label={option.label}
            disabled={disabled}
            onPress={() => begin(option.plan)}
          />
        ))}
        <Action label="Not now" onPress={() => onChoose(false)} />
      </Section>
    );
  }
  const countingDown = timer.remainingMs !== null && timer.status !== "expired";
  const clock = countingDown
    ? formatFocusClock(timer.remainingMs ?? 0)
    : formatFocusClock(timer.phase === "work" ? timer.workMs : timer.breakMs);
  const label = phaseLabel(timer);
  const stopped = timer.status === "paused" || timer.status === "interrupted";
  // Only an interval plan has a break to switch to.
  const breaks = focus.snapshot?.breakMinutes != null;
  return (
    <Section title="Focus">
      <View style={{ paddingVertical: spacing.md, alignItems: "center", gap: spacing.xs }}>
        <Text style={{ color: t.secondary, fontSize: 15 }}>{label}</Text>
        <Text
          accessibilityRole="timer"
          accessibilityLabel={`${label}, ${clock} ${countingDown ? "left" : "so far"}`}
          style={{
            color: t.ink,
            fontSize: 44,
            fontWeight: "600",
            fontVariant: ["tabular-nums"],
          }}
        >
          {clock}
        </Text>
      </View>
      <Actions>
        {stopped ? (
          <Action label="Resume" disabled={disabled} onPress={() => focus.command("resume")} />
        ) : timer.status === "running" ? (
          <>
            <Action label="Pause" disabled={disabled} onPress={() => focus.command("pause")} />
            <Action
              label="Interrupted"
              accessibilityLabel="Mark as interrupted"
              disabled={disabled}
              onPress={() => focus.command("interrupt")}
            />
          </>
        ) : null}
        {breaks && !stopped && (
          <Action
            label={timer.phase === "work" ? "Take a break" : "Back to work"}
            disabled={disabled}
            onPress={() => focus.command(timer.phase === "work" ? "start-break" : "start-work")}
          />
        )}
        <Action label="Stop" disabled={disabled} onPress={() => focus.command("end")} />
      </Actions>
    </Section>
  );
}
