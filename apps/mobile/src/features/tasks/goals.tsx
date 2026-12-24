import type { FinanceGoal, Goal, GoalLink } from "@personal-os/domain";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { GlassButton } from "../../components/glass-button";
import { Icon, type IconName } from "../../components/icons";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { Screen } from "../../components/screen";
import { radius, spacing, touchTarget, useTheme, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import { useAuth } from "../auth/context";
import { confirmedProgress, goalSummary } from "../finances/goal-progress";
import { BackToBrowse } from "./back-to-browse";
import { useTaskSearch } from "./data";
import { useGoals, useMoneyGoals, useToday } from "./goal-data";
import { goalDetail, goalLinks, orderGoals, showsProgress } from "./goal-logic";
import { Summit, summitHeight } from "./goal-picture";
import { useHabits } from "./habit-data";
import { habitProgress } from "./habit-logic";
import { listTint } from "./list-presentation";
import { climbDetail, climbingGoal, goalLabels } from "./picture-logic";
import { Group, PageHeading, Section, State } from "./ui";

const openGoal = (id: string) => router.push({ pathname: "/task-goal", params: { id } });

/** What the person is working toward, with the projects and habits that move each one. */
export function GoalsScreen() {
  const t = useTheme();
  const query = useGoals();
  const money = useMoneyGoals();
  const today = useToday();
  const { search } = useTaskSearch();
  const term = search.trim().toLocaleLowerCase();
  const matches = (...text: (string | null)[]) => text.join(" ").toLocaleLowerCase().includes(term);
  const goals = orderGoals(query.data ?? []).filter((goal) =>
    matches(goal.title, goal.description, ...goal.links.map((link) => link.title)),
  );
  const current = goals.filter((goal) => goal.status !== "completed");
  const completed = goals.filter((goal) => goal.status === "completed");
  // A money goal that belongs to a goal here is shown there, so it never appears twice.
  const claimed = new Set(
    (query.data ?? []).flatMap((goal) =>
      goalLinks(goal, "finance_goal").map((link) => link.targetId),
    ),
  );
  const loose = (money.data ?? []).filter(
    (goal) => goal.status !== "completed" && !claimed.has(goal.id) && matches(goal.name),
  );
  // Unread money goals may still be open, so they are never counted as finished.
  const moneyFinished = money.isSuccess && money.data.every((goal) => goal.status === "completed");
  const climbing = hasPictures ? climbingGoal(current) : undefined;
  const others = current.filter((goal) => goal !== climbing);
  const refresh = () => Promise.all([query.refetch(), money.refetch()]);
  const cards = others.map((goal) => (
    <View key={goal.id} style={{ marginBottom: spacing.lg }}>
      <GoalCard goal={goal} today={today} money={money.data ?? []} />
    </View>
  ));
  const retry = query.isError && !query.data ? () => void query.refetch() : undefined;
  const more = (
    <>
      {loose.length > 0 && (
        <Section title="Also in Finances">
          {loose.map((goal) => (
            <MoneyRow key={goal.id} goal={goal} />
          ))}
        </Section>
      )}
      {completed.length > 0 && (
        <Section title="Completed">
          {completed.map((goal) => (
            <Pressable
              key={goal.id}
              accessibilityRole="button"
              accessibilityLabel={goal.title}
              onPress={() => openGoal(goal.id)}
              style={({ pressed }) => ({
                minHeight: touchTarget,
                paddingHorizontal: spacing.lg,
                justifyContent: "center",
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Text style={{ color: t.secondary, fontSize: 17 }}>{goal.title}</Text>
            </Pressable>
          ))}
        </Section>
      )}
    </>
  );
  // A search lists its matches without a drawing of one of them.
  if (hasPictures && !term) {
    const lead = <BackToBrowse color={picturePalette.summit.ink} />;
    if (climbing)
      return (
        <PictureScreen onRefresh={refresh} picture={{ ...summitPicture(climbing, today), lead }}>
          <GoalLinks goal={climbing} money={money.data ?? []} title="What’s moving it" />
          {others.length > 0 && (
            <View>
              <Text
                accessibilityRole="header"
                style={{
                  color: t.ink,
                  fontSize: 20,
                  fontWeight: "700",
                  marginBottom: spacing.md,
                }}
              >
                Other goals
              </Text>
              {cards}
            </View>
          )}
          <View>{more}</View>
        </PictureScreen>
      );
    return (
      <PictureScreen
        onRefresh={refresh}
        picture={{
          ...plainSky(
            query.isPending
              ? "loading"
              : retry
                ? "failed"
                : current.length
                  ? current.every((goal) => goal.status === "paused")
                    ? "paused"
                    : "unmeasured"
                  : completed.length && moneyFinished
                    ? "finished"
                    : "empty",
          ),
          lead,
        }}
      >
        {(query.isPending || retry) && <State loading={query.isPending} retry={retry} />}
        <View>
          {cards}
          {more}
        </View>
      </PictureScreen>
    );
  }
  return (
    <Screen chrome tabBar onRefresh={refresh}>
      <BackToBrowse />
      <PageHeading title="Goals" />
      <View style={{ height: spacing.md }} />
      {cards}
      {!current.length && !(query.isSuccess && (loose.length || completed.length)) && (
        <State
          loading={query.isPending}
          retry={retry}
          empty={
            term
              ? "No matching goals."
              : "What would you like to change? A direction is enough. You can measure it later."
          }
        />
      )}
      {more}
    </Screen>
  );
}

/** The goal as a mountain, with a way into the goal itself. */
function summitPicture(goal: Goal, today: string): PictureProps {
  const palette = picturePalette.summit;
  const labels = goalLabels(goal);
  return {
    palette,
    title: goal.title,
    detail: climbDetail(goal, today),
    actions: (
      <View style={{ flexDirection: "row", marginTop: spacing.md }}>
        <GlassButton
          label="Open goal"
          on={{ ink: palette.ink, dark: palette.dark }}
          onPress={() => openGoal(goal.id)}
        />
      </View>
    ),
    art: <Summit share={goal.progress / 100} you={labels.you} summit={labels.top} />,
    artHeight: summitHeight,
    artLabel: labels.you
      ? `At ${labels.you} on the way to ${labels.top}`
      : `At the top, ${labels.top}`,
  };
}

const plainSkies = {
  loading: { title: "Finding your goals…" },
  failed: { title: "Your goals didn’t load" },
  unmeasured: {
    title: "How will you know?",
    detail: "Measure a goal, and this shows how far up you are.",
  },
  paused: { title: "Your goals are paused", detail: "Pick one up again whenever you’re ready." },
  finished: { title: "You finished every goal" },
  empty: {
    title: "What would you like to change?",
    detail: "A direction is enough. You can measure it later.",
  },
};
/** No goal to climb yet, so the sky holds only words. */
const plainSky = (state: keyof typeof plainSkies): PictureProps => ({
  ...plainSkies[state],
  palette: picturePalette.fog,
  art: null,
  // The drawing usually follows a load, so its room is kept.
  artHeight: state === "loading" ? summitHeight : 44,
});

/** Rows for the projects, habits, tasks and money connected to a goal. */
function useGoalLinks(goal: Goal, money: readonly FinanceGoal[]) {
  const habits = useHabits();
  const habitOf = (id: string) => habits.data?.habits.find((habit) => habit.id === id);
  const row = (link: GoalLink): ReactNode => {
    switch (link.kind) {
      case "project":
        return (
          <LinkRow
            key={link.targetId}
            icon="target"
            title={link.title}
            value={
              link.openTasks
                ? `${link.openTasks} ${link.openTasks === 1 ? "task" : "tasks"}`
                : link.completedTasks
                  ? "Done"
                  : undefined
            }
            onPress={() =>
              router.push({
                pathname: "/task-browser",
                params: { title: link.title, view: "all", kind: "task", projectId: link.targetId },
              })
            }
          />
        );
      case "habit": {
        const habit = habitOf(link.targetId);
        return (
          <LinkRow
            key={link.targetId}
            icon="refresh"
            title={link.title}
            value={habit?.archived || habit?.paused ? "Paused" : habit && habitProgress(habit)}
            onPress={() => router.push({ pathname: "/task-habit", params: { id: link.targetId } })}
          />
        );
      }
      case "task":
        return (
          <LinkRow
            key={link.targetId}
            icon="check"
            title={link.title}
            value={link.completed ? "Done" : undefined}
            onPress={() =>
              router.push({
                pathname: "/task-editor",
                params: { id: link.targetId, kind: "task" },
              })
            }
          />
        );
      case "finance_goal": {
        const record = money.find((item) => item.id === link.targetId);
        return record ? <MoneyRow key={link.targetId} goal={record} /> : null;
      }
      default:
        return null;
    }
  };
  return goal.links.map(row).filter(Boolean);
}

function GoalLinks({
  goal,
  money,
  title,
}: {
  goal: Goal;
  money: readonly FinanceGoal[];
  title: string;
}) {
  const t = useTheme();
  const rows = useGoalLinks(goal, money);
  if (!rows.length) return null;
  return (
    <View style={{ gap: spacing.md }}>
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
        {title}
      </Text>
      <Group>{rows}</Group>
    </View>
  );
}

function GoalCard({
  goal,
  today,
  money,
}: {
  goal: Goal;
  today: string;
  money: readonly FinanceGoal[];
}) {
  const t = useTheme();
  const rows = useGoalLinks(goal, money);
  const look = useLooks()("goal", goal.id);
  const detail = goalDetail(goal, today);
  return (
    <Group>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={goal.title}
        accessibilityValue={showsProgress(goal) ? { text: `${goal.progress}%` } : undefined}
        accessibilityHint="Opens the goal"
        onPress={() => openGoal(goal.id)}
        style={({ pressed }) => ({
          padding: spacing.lg,
          gap: spacing.sm,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          <RecordIcon icon={lookIcon(look, goal.title, "target")} color={look.color} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.ink, fontSize: 19, fontWeight: "600" }}>{goal.title}</Text>
            {!!detail && <Text style={{ color: t.secondary, fontSize: 15 }}>{detail}</Text>}
          </View>
        </View>
        {showsProgress(goal) && (
          <View
            testID={`goal-progress-${goal.id}`}
            style={{
              height: 6,
              borderRadius: radius.control,
              backgroundColor: t.line,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: `${goal.progress}%`,
                height: 6,
                backgroundColor: listTint(look.color, t.dark, workspaceColor(t, "tasks")),
              }}
            />
          </View>
        )}
      </Pressable>
      {hasPictures && !showsProgress(goal) && (
        <LinkRow
          icon="target"
          title="How will you know?"
          value="Add"
          onPress={() => openGoal(goal.id)}
        />
      )}
      {rows}
    </Group>
  );
}

function LinkRow({
  icon,
  title,
  value,
  subtitle,
  onPress,
}: {
  icon: IconName;
  title: string;
  value?: string | undefined;
  subtitle?: string | undefined;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityValue={value ? { text: value } : undefined}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={20} color={t.secondary} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: t.ink, fontSize: 17 }}>{title}</Text>
        {!!subtitle && <Text style={{ color: t.secondary, fontSize: 13 }}>{subtitle}</Text>}
      </View>
      {!!value && (
        <Text style={{ color: t.secondary, fontSize: 15, fontVariant: ["tabular-nums"] }}>
          {value}
        </Text>
      )}
    </Pressable>
  );
}

/** Finance owns the money and its confirmation rules, so this row only repeats its own words. */
function MoneyRow({ goal }: { goal: FinanceGoal }) {
  const { state } = useAuth();
  const progress = confirmedProgress(goal, state.user?.id, useToday());
  return (
    <LinkRow
      icon="finances"
      title={goal.name}
      subtitle={goalSummary(goal, progress)}
      value={progress?.percent == null ? undefined : `${progress.percent}%`}
      onPress={() => router.push({ pathname: "/finance-goal", params: { id: goal.id } })}
    />
  );
}
