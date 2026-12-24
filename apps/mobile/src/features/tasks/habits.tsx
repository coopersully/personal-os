import type { HabitSuggestion, TrackedHabit } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { hasPictures } from "../../components/picture-chrome";
import { Screen } from "../../components/screen";
import { radius, spacing, touchTarget, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import {
  type DecisionResult,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { BackToBrowse } from "./back-to-browse";
import { refreshTaskReads, useTaskAction, useTaskApi, useTaskSearch } from "./data";
import { useHabitLog, useHabits, useHabitTimers } from "./habit-data";
import {
  canTime,
  habitDetail,
  habitProgress,
  habitToday,
  suggestionCopy,
  timerDetail,
} from "./habit-logic";
import { listTint } from "./list-presentation";
import { habitsTitle } from "./picture-logic";
import { Action, Group, PageHeading, Section, State } from "./ui";

type Suggested = StackDecision & { suggestion: HabitSuggestion };

/** What the person wants to repeat, this week's progress and at most one suggestion for each. */
export function HabitsScreen() {
  const t = useTheme();
  const api = useTaskApi();
  const client = useQueryClient();
  const query = useHabits();
  const timed = !!query.data?.habits.some(canTime);
  const timers = useHabitTimers(timed);
  const { search } = useTaskSearch();
  const term = search.trim().toLocaleLowerCase();
  const matching = (query.data?.habits ?? []).filter((habit) =>
    `${habit.name} ${habit.cue ?? ""}`.toLocaleLowerCase().includes(term),
  );
  const active = matching.filter((habit) => !habit.archived);
  const archived = matching.filter((habit) => habit.archived);
  const decisions = (query.data?.suggestions ?? []).map(
    (suggestion): Suggested => ({
      key: `habit:${suggestion.habitId}:${suggestion.weekStart}:${suggestion.startsAt}`,
      workspace: "tasks",
      ...suggestionCopy(suggestion),
      suggestion,
    }),
  );
  async function decide(decision: Suggested, side: "yes" | "no"): Promise<DecisionResult> {
    const { habitId, weekStart, evidence, startsAt } = decision.suggestion;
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
  }
  return (
    <Screen
      chrome
      tabBar
      onRefresh={() => Promise.all([query.refetch(), timed && timers.refetch()])}
    >
      <BackToBrowse />
      <PageHeading title={hasPictures && !term ? habitsTitle(active) : "Habits"} />
      <Text style={{ color: t.secondary, fontSize: 13, marginBottom: spacing.lg }}>
        This week, starting Monday
      </Text>
      {!term && decisions.length > 0 && (
        <View style={{ marginBottom: spacing.xl }}>
          <DecisionStack decisions={decisions} decide={decide} />
        </View>
      )}
      {active.length > 0 && hasPictures ? (
        <View style={{ gap: spacing.md }}>
          {active.map((habit) => (
            <HabitCard
              key={habit.id}
              habit={habit}
              timer={timerDetail(timers.data?.sessions ?? [], habit.trackerId)}
            />
          ))}
        </View>
      ) : active.length > 0 ? (
        <Group>
          {active.map((habit) => (
            <HabitRow
              key={habit.id}
              habit={habit}
              timer={timerDetail(timers.data?.sessions ?? [], habit.trackerId)}
            />
          ))}
        </Group>
      ) : (
        <State
          loading={query.isPending}
          retry={query.isError && !query.data ? () => void query.refetch() : undefined}
          empty={
            term
              ? "No matching habits."
              : "What would you like to do more often? Add it with a number of days a week."
          }
        />
      )}
      {archived.length > 0 && (
        <View style={{ marginTop: spacing.xl }}>
          <Section title="Archived">
            {archived.map((habit) => (
              <ArchivedRow key={habit.id} habit={habit} />
            ))}
          </Section>
        </View>
      )}
    </Screen>
  );
}

/** Everything a habit's row and card share: its look, today's check and what a tap does. */
function useHabitRow(habit: TrackedHabit, timer: string | undefined) {
  const t = useTheme();
  const entries = useHabitLog();
  const look = useLooks()("habit", habit.id);
  const color = listTint(look.color, t.dark, workspaceColor(t, "tasks"));
  const today = habitToday(habit);
  const [entry] = today?.entries ?? [];
  const checked = !!entry;
  const detail = timer ?? habitDetail(habit);
  const open = () => router.push({ pathname: "/task-habit", params: { id: habit.id } });
  const press = () => {
    if (!today) return;
    // An amount needs a number, so it opens the habit instead of guessing one.
    if (habit.kind !== "yes_no") open();
    else if (entry) void entries.remove(habit, entry);
    else void entries.log(habit, today, true);
  };
  const check = (
    <Pressable
      accessibilityRole={habit.kind === "yes_no" ? "checkbox" : "button"}
      accessibilityLabel={`Log ${habit.name} today`}
      accessibilityState={{ disabled: entries.pending, checked }}
      disabled={entries.pending}
      onPress={press}
      style={({ pressed }) => ({
        width: touchTarget,
        height: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: entries.pending || pressed ? 0.6 : 1,
      })}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: 12,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: checked ? 0 : 2,
          borderColor: t.line,
          backgroundColor: checked ? t.tasks : "transparent",
        }}
      >
        {checked ? (
          <Icon name="save" size={16} color={t.white} />
        ) : habit.kind === "yes_no" ? null : (
          <Icon name="add" size={14} color={t.secondary} />
        )}
      </View>
    </Pressable>
  );
  const link = {
    accessibilityRole: "button" as const,
    accessibilityLabel: habit.name,
    accessibilityValue: { text: `${habitProgress(habit)} days this week` },
    accessibilityHint: "Opens the habit",
    onPress: open,
  };
  return { t, look, color, detail, check, link };
}

type HabitRowProps = { habit: TrackedHabit; timer?: string | undefined };

/** A habit on iPhone: one bead for each day planned, filled as days are logged, in any order. */
function HabitCard({ habit, timer }: HabitRowProps) {
  const { t, look, color, detail, check, link } = useHabitRow(habit, timer);
  return (
    <View
      style={{
        borderRadius: 22,
        borderCurve: "continuous",
        backgroundColor: t.surface,
      }}
    >
      <Pressable
        {...link}
        style={({ pressed }) => ({
          padding: spacing.lg,
          gap: spacing.md,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.md,
            paddingRight: touchTarget - spacing.md,
          }}
        >
          <RecordIcon
            icon={lookIcon(look, habit.name, "refresh")}
            color={color}
            shape="round"
            size={36}
            solid
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>{habit.name}</Text>
            {!!detail && (
              <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
                {detail}
              </Text>
            )}
          </View>
          <Text style={{ color: t.secondary, fontSize: 15, fontVariant: ["tabular-nums"] }}>
            {habitProgress(habit)}
          </Text>
        </View>
        {!habit.paused && (
          <View testID={`habit-progress-${habit.id}`} style={{ flexDirection: "row", gap: 7 }}>
            {habit.week.days.slice(0, habit.daysPerWeek).map(({ date }, index) => {
              const filled = index < habit.week.completed;
              return (
                <View
                  key={date}
                  testID={filled ? "bead-filled" : "bead-open"}
                  style={{
                    flex: 1,
                    height: 30,
                    borderRadius: 15,
                    borderWidth: filled ? 0 : 2,
                    borderColor: withAlpha(color, 0.4),
                    backgroundColor: filled ? color : "transparent",
                  }}
                />
              );
            })}
          </View>
        )}
      </Pressable>
      <View style={{ position: "absolute", top: 12, right: spacing.sm }}>{check}</View>
    </View>
  );
}

function HabitRow({ habit, timer }: HabitRowProps) {
  const { t, look, color, detail, check, link } = useHabitRow(habit, timer);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: spacing.sm }}>
      {check}
      <Pressable
        {...link}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          padding: spacing.md,
          paddingRight: spacing.lg,
          gap: spacing.sm,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          <RecordIcon icon={lookIcon(look, habit.name, "refresh")} color={look.color} size={32} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.ink, fontSize: 17 }}>{habit.name}</Text>
            {!!detail && (
              <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13 }}>
                {detail}
              </Text>
            )}
          </View>
          <Text style={{ color: t.secondary, fontSize: 15, fontVariant: ["tabular-nums"] }}>
            {habitProgress(habit)}
          </Text>
        </View>
        {!habit.paused && (
          <View
            testID={`habit-progress-${habit.id}`}
            style={{
              height: 6,
              borderRadius: radius.control,
              backgroundColor: t.line,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: `${Math.min(100, (habit.week.completed / habit.daysPerWeek) * 100)}%`,
                height: 6,
                backgroundColor: color,
              }}
            />
          </View>
        )}
      </Pressable>
    </View>
  );
}

function ArchivedRow({ habit }: { habit: TrackedHabit }) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: spacing.lg,
        minHeight: touchTarget,
      }}
    >
      <Text style={{ flex: 1, color: t.secondary, fontSize: 17 }}>{habit.name}</Text>
      <Action
        label="Restore"
        accessibilityLabel={`Restore ${habit.name}`}
        disabled={action.pending}
        onPress={() =>
          void action.run(
            "Restoring…",
            () => api.updateHabit(habit.id, { expectedRevision: habit.revision, archived: false }),
            undefined,
            undefined,
            () => ({ message: `${habit.name} restored` }),
          )
        }
      />
    </View>
  );
}
