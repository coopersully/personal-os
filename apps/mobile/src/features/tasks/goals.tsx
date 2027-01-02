import type { FinanceGoal, Goal, GoalLink } from "@personal-os/domain";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { useWorkspaceHeader } from "../../components/header-page";
import { HoldPressable } from "../../components/hold-pressable";
import { Icon, type IconName } from "../../components/icons";
import { MeterFill } from "../../components/motion";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { RowPressable } from "../../components/row-pressable";
import { Screen } from "../../components/screen";
import { radius, spacing, touchTarget, useTheme, withAlpha, workspaceColor } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon, recordLook } from "../appearance/record-icon";
import { useAuth } from "../auth/context";
import { confirmedProgress, goalSummary } from "../finances/goal-progress";
import { progressAction } from "../progress/data";
import { useTaskSearch } from "./data";
import { useGoalMenu } from "./goal-actions";
import { useGoalActions, useGoals, useMoneyGoals, useToday } from "./goal-data";
import { goalDay, goalDetail, goalLinks, orderGoals, showsProgress } from "./goal-logic";
import { Summit, summitHeight } from "./goal-picture";
import { useHabits } from "./habit-data";
import { habitProgress } from "./habit-logic";
import { listTint } from "./list-presentation";
import { PageRow, Patch, RowGroup, SectionTitle } from "./page-parts";
import { climbDetail, climbingGoal, goalLabels } from "./picture-logic";
import { Action, Group, PageHeading, Section, State } from "./ui";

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
            <RowPressable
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
            </RowPressable>
          ))}
        </Section>
      )}
    </>
  );
  const newGoal = () => router.push("/task-goal");
  useWorkspaceHeader({
    detail: { title: "Goals" },
    menu: [
      // Alone, "New goal" would be a second + beside the round one.
      ...(climbing
        ? [
            {
              id: "open",
              label: "Open goal",
              icon: "flag" as const,
              onPress: () => openGoal(climbing.id),
            },
            { id: "new", label: "New goal", icon: "add" as const, onPress: newGoal },
          ]
        : []),
      progressAction("tasks"),
    ],
  });
  // A search lists its matches without a drawing of one of them.
  if (hasPictures) {
    const rest = (
      <>
        {!!(term ? current : others).length && (
          <View style={{ gap: spacing.md }}>
            {(climbing || term) && <SectionTitle title={term ? "Goals" : "Other goals"} />}
            <RowGroup>
              {(term ? current : others).map((goal) => (
                <GoalRow key={goal.id} goal={goal} today={today} />
              ))}
            </RowGroup>
          </View>
        )}
        {loose.length > 0 && (
          <View style={{ gap: spacing.md }}>
            <SectionTitle title="Also in Finances" />
            <RowGroup>
              {loose.map((goal) => (
                <MoneyRow key={goal.id} goal={goal} />
              ))}
            </RowGroup>
          </View>
        )}
        {completed.length > 0 && (
          <View style={{ gap: spacing.md }}>
            <SectionTitle title="Completed" />
            <RowGroup>
              {completed.map((goal) => (
                <CompletedRow key={goal.id} goal={goal} />
              ))}
            </RowGroup>
          </View>
        )}
      </>
    );
    if (term)
      return (
        <Screen chrome tabBar onRefresh={refresh}>
          {goals.length + loose.length > 0 ? (
            <View style={{ gap: spacing.lg }}>{rest}</View>
          ) : (
            <State loading={query.isPending} retry={retry} empty="No matching goals." />
          )}
        </Screen>
      );
    const state = query.isPending
      ? "loading"
      : retry
        ? "failed"
        : current.length
          ? current.every((goal) => goal.status === "paused")
            ? "paused"
            : "unmeasured"
          : completed.length && moneyFinished
            ? "finished"
            : "empty";
    return (
      <PictureScreen
        onRefresh={refresh}
        picture={climbing ? summitPicture(climbing, today) : plainSky(state)}
      >
        {climbing && <GoalLinks goal={climbing} money={money.data ?? []} />}
        {!climbing && (query.isPending || retry) && (
          <State loading={query.isPending} retry={retry} />
        )}
        {rest}
        {(state === "empty" || state === "finished") && (
          <Action label="New goal" onPress={newGoal} />
        )}
      </PictureScreen>
    );
  }
  return (
    <Screen chrome tabBar onRefresh={refresh}>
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
    art: <Summit id={goal.id} share={goal.progress / 100} you={labels.you} summit={labels.top} />,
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
  palette: state === "loading" ? picturePalette.summit : picturePalette.fog,
  waiting: state === "loading",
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
            color="#a06a00"
            value={
              hasPictures && link.openTasks + link.completedTasks
                ? `${link.completedTasks} of ${link.openTasks + link.completedTasks} done`
                : link.openTasks
                  ? `${link.openTasks} ${link.openTasks === 1 ? "task" : "tasks"}`
                  : link.completedTasks
                    ? "Done"
                    : undefined
            }
            onPress={() =>
              router.push({
                pathname: hasPictures ? "/tasks/project" : "/task-browser",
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
            color="#007f3d"
            value={
              habit?.archived || habit?.paused
                ? "Paused"
                : habit && `${habitProgress(habit)}${hasPictures ? " this week" : ""}`
            }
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

function GoalLinks({ goal, money }: { goal: Goal; money: readonly FinanceGoal[] }) {
  const rows = useGoalLinks(goal, money);
  if (!rows.length) return null;
  return (
    <View style={{ gap: spacing.md }}>
      <SectionTitle title="What’s moving it" />
      <RowGroup>{rows}</RowGroup>
    </View>
  );
}

function CompletedRow({ goal }: { goal: Goal }) {
  const hold = useGoalMenu(goal, { action: useGoalActions() });
  return <PageRow title={goal.title} done hold={hold} onPress={() => openGoal(goal.id)} />;
}

/** Another goal on iPhone: how far it is and its date, or a way to say how you will know. */
function GoalRow({ goal, today }: { goal: Goal; today: string }) {
  const t = useTheme();
  const look = recordLook("goal", goal, useLooks());
  const color = listTint(look.color, t.dark, t.tasks);
  const hold = useGoalMenu(goal, { action: useGoalActions() });
  const measured = showsProgress(goal);
  const facts = [
    goal.status === "paused" && "Paused",
    goal.targetDate && goalDay(goal.targetDate, today),
  ].filter(Boolean);
  return (
    <PageRow
      title={goal.title}
      leading={<Patch icon={lookIcon(look, goal.title, "target")} color={color} />}
      value={measured ? undefined : "Add"}
      action
      accessibilityValue={
        measured ? [`${goal.progress}%`, ...facts].join(", ") : "How will you know?"
      }
      detail={
        measured ? (
          <View style={{ gap: 4, marginTop: 6 }}>
            <View
              testID={`goal-progress-${goal.id}`}
              style={{
                height: 6,
                borderRadius: 3,
                backgroundColor: withAlpha(t.ink, 0.1),
                overflow: "hidden",
              }}
            >
              <MeterFill
                percent={goal.progress}
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: color,
                }}
              />
            </View>
            {facts.length > 0 && (
              <Text maxFontSizeMultiplier={1.6} style={{ color: t.secondary, fontSize: 13 }}>
                {facts.join(" · ")}
              </Text>
            )}
          </View>
        ) : (
          [...facts, "How will you know?"].join(" · ")
        )
      }
      hold={hold}
      onPress={() => openGoal(goal.id)}
    />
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
  const look = recordLook("goal", goal, useLooks());
  const detail = goalDetail(goal, today);
  const hold = useGoalMenu(goal, { action: useGoalActions() });
  return (
    <Group>
      <HoldPressable
        hold={hold}
        name={goal.title}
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
            <MeterFill
              percent={goal.progress}
              style={{
                height: 6,
                backgroundColor: listTint(look.color, t.dark, workspaceColor(t, "tasks")),
              }}
            />
          </View>
        )}
      </HoldPressable>
      {rows}
    </Group>
  );
}

function LinkRow({
  icon,
  color = "#55555c",
  title,
  value,
  subtitle,
  onPress,
}: {
  icon: IconName;
  /** The icon's patch on iPhone. */
  color?: string;
  title: string;
  value?: string | undefined;
  subtitle?: string | undefined;
  onPress: () => void;
}) {
  const t = useTheme();
  if (hasPictures)
    return (
      <PageRow
        title={title}
        leading={<Patch icon={icon} color={color} />}
        detail={[subtitle, value].filter(Boolean).join(" · ") || undefined}
        accessibilityValue={value}
        onPress={onPress}
      />
    );
  return (
    <RowPressable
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
    </RowPressable>
  );
}

/** Finance owns the money and its confirmation rules, so this row only repeats its own words. */
function MoneyRow({ goal }: { goal: FinanceGoal }) {
  const { state } = useAuth();
  const progress = confirmedProgress(goal, state.user?.id, useToday());
  return (
    <LinkRow
      icon="finances"
      color="#007f3d"
      title={goal.name}
      subtitle={goalSummary(goal, progress)}
      value={progress?.percent == null ? undefined : `${progress.percent}%`}
      onPress={() => router.push({ pathname: "/finance-goal", params: { id: goal.id } })}
    />
  );
}
