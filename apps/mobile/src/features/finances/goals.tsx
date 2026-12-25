import { ApiClientError } from "@personal-os/api-client";
import type { FinanceGoal } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { editorActionsOptions } from "../../components/editor-header";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon, RecordIcon } from "../appearance/record-icon";
import { goalDay, timeLeft } from "../tasks/goal-logic";
import { Summit, summitHeight } from "../tasks/goal-picture";
import { shortAmount } from "../tasks/picture-logic";
import { useFinance, useFinanceRead } from "./data";
import { confirmChoice } from "./goal-confirm";
import {
  type ConfirmedGoalProgress,
  confirmedProgress,
  goalDate,
  goalPriorities,
  goalStatusLabel,
  goalSummary,
  goalTarget,
} from "./goal-progress";
import { monthName, wholeMoney } from "./money-pictures";
import { confirmedRejection, localToday } from "./mutations";
import { formatMoney } from "./presentation";
import { PushedPage } from "./pushed-page";
import {
  IconTile,
  iconTone,
  moneyTone,
  namedIcon,
  SheetRow,
  SheetRows,
  SheetSection,
} from "./sheet";
import {
  AddControl,
  Card,
  Copy,
  FinanceRow,
  FinanceScreen,
  financeReads,
  Metric,
  ReadState,
  Section,
} from "./ui";

function useGoals() {
  const { owner, timezone } = useFinance();
  const query = useFinanceRead(["goals"], (api) => api.listFinanceGoals());
  return { query, owner, today: timezone ? localToday(timezone) : undefined };
}

function GoalIcon({ goal }: { goal: FinanceGoal }) {
  const look = useLooks()("finance_goal", goal.id);
  return <RecordIcon icon={lookIcon(look, goal.name, "target")} color={look.color} size={32} />;
}

/** Plan › Wealth: every goal that has not been removed, and the command that adds one. */
export function FinanceGoals() {
  const { query, owner, today } = useGoals();
  const goals = query.data?.data.filter((goal) => goal.status !== "removed") ?? [];
  return (
    <Section
      title="Goals"
      beside
      action={<AddControl label="Add goal" onPress={() => router.push("/finance-goal-edit")} />}
    >
      <ReadState query={query}>
        {goals.length ? (
          <Card rows>
            {goals.map((goal) => {
              const progress = confirmedProgress(goal, owner, today);
              return (
                <HeldGoalRow
                  key={goal.id}
                  goal={goal}
                  title={goal.name}
                  subtitle={goalSummary(goal, progress)}
                  value={progress?.percent == null ? undefined : `${progress.percent}%`}
                  leading={<GoalIcon goal={goal} />}
                  onPress={() =>
                    router.push({ pathname: "/finance-goal", params: { id: goal.id } })
                  }
                />
              );
            })}
          </Card>
        ) : (
          <Card>
            <Copy secondary>No goals yet.</Copy>
          </Card>
        )}
      </ReadState>
    </Section>
  );
}

/** "Car by December", with the year only when it isn't this one. */
function goalTitle(goal: FinanceGoal, today: string | undefined) {
  if (!goal.deadline) return goal.name;
  const month = monthName(goal.deadline);
  return today?.slice(0, 4) === goal.deadline.slice(0, 4)
    ? `${goal.name} by ${month}`
    : `${goal.name} by ${month} ${goal.deadline.slice(0, 4)}`;
}

/** The goals under the plan on iPhone: how far along each is, from confirmed progress only. */
export function GoalsSheet({ action }: { action: { label: string; onPress: () => void } }) {
  const { query, owner, today } = useGoals();
  const looks = useLooks();
  // A finished goal is no longer fed by the plan. Plan's "What you own and owe" still lists it.
  const goals = (query.data?.data ?? []).filter(
    (goal) => goal.status === "active" || goal.status === "paused",
  );
  return (
    <SheetSection title="Goals" action={action}>
      <ReadState query={query}>
        {goals.length ? (
          <SheetRows>
            {goals.map((goal) => {
              const progress = confirmedProgress(goal, owner, today);
              const look = looks("finance_goal", goal.id);
              const icon = look.icon
                ? lookIcon(look, "", "target")
                : namedIcon(goal.name, "target");
              const target = wholeMoney(goal.targetAmount, progress?.currency);
              return (
                <HeldGoalSheetRow
                  key={goal.id}
                  goal={goal}
                  title={goalTitle(goal, today)}
                  detail={[
                    progress
                      ? `${wholeMoney(progress.amount, progress.currency)} of ${target}`
                      : `${target} to save. Progress isn’t confirmed yet.`,
                    goal.status === "paused" ? "Paused" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  progress={progress?.percent == null ? undefined : progress.percent / 100}
                  leading={<IconTile icon={icon} tone={look.color ?? iconTone(icon)} />}
                  onPress={() =>
                    router.push({ pathname: "/finance-goal", params: { id: goal.id } })
                  }
                />
              );
            })}
          </SheetRows>
        ) : (
          <SheetRows>
            <SheetRow
              title="Save for something"
              detail="Name it, and part of each paycheck can go there"
              leading={<IconTile icon="target" tone={moneyTone.green} />}
              onPress={() => router.push("/finance-goal-edit")}
            />
          </SheetRows>
        )}
      </ReadState>
    </SheetSection>
  );
}

type Lifecycle = "pause" | "resume" | "complete" | "remove";
const lifecycleCopy: Record<Lifecycle, { loading: string; done: string; verb: string }> = {
  pause: { loading: "Pausing goal…", done: "Goal paused", verb: "pause" },
  resume: { loading: "Resuming goal…", done: "Goal resumed", verb: "resume" },
  complete: { loading: "Completing goal…", done: "Goal marked complete", verb: "complete" },
  remove: { loading: "Removing goal…", done: "Goal removed", verb: "remove" },
};

/** A goal's actions: edit, confirm progress, pause or resume, complete and remove. */
function useGoalActions(goal: FinanceGoal | undefined): RowAction[] {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  // An unconfirmed change keeps its key, so trying the same change again cannot act twice.
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);

  async function change(operation: Lifecycle) {
    if (!goal || !owner || busy.current) return;
    busy.current = true;
    setPending(true);
    const copy = lifecycleCopy[operation];
    const id = actionToast(copy.loading).loading();
    const input = { operation, goalId: goal.id, expectedVersion: goal.version };
    const payload = JSON.stringify(input);
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    const refresh = () => client.invalidateQueries({ queryKey: ["finances", owner] });
    try {
      const result = await api.manageFinanceGoal({ ...input, idempotencyKey: attempt.current.key });
      if (active.current !== owner) return void dismissToast(id);
      attempt.current = null;
      if (result.outcome !== "completed") {
        // The shown goal may be stale: the next attempt needs its latest version.
        await refresh();
        if (active.current !== owner) return void dismissToast(id);
        if (result.outcome === "failed") actionToast(result.communication.headline).error({ id });
        else actionToast(result.communication.headline).info({ id });
        return;
      }
      if (operation === "remove") {
        actionToast(copy.done).success({ id });
        // A removed goal has no page to stay on.
        router.back();
        void refresh();
        return;
      }
      // The actions stay disabled until the new version is on screen, so a second press
      // cannot send the version this change just replaced.
      await refresh();
      if (active.current !== owner) return void dismissToast(id);
      actionToast(copy.done).success({ id });
    } catch (error) {
      if (confirmedRejection(error)) attempt.current = null;
      // Rejected or unknown, the shown goal may be stale: re-read it before the next attempt.
      await refresh();
      if (active.current !== owner) return void dismissToast(id);
      actionToast(
        error instanceof ApiClientError && error.status === 409
          ? "This goal changed elsewhere. Review the latest version before trying again."
          : confirmedRejection(error)
            ? `Couldn’t ${copy.verb} this goal. Nothing was changed.`
            : `Couldn’t confirm the goal was changed. Check its status before trying again.`,
      ).error({ id });
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  }

  if (!goal) return [];
  const actions: RowAction[] = [
    {
      id: "edit",
      label: "Edit goal",
      icon: "edit",
      disabled: pending,
      onPress: () => router.push({ pathname: "/finance-goal-edit", params: { id: goal.id } }),
    },
    {
      id: "progress",
      label: "Confirm progress",
      icon: "target",
      disabled: pending,
      onPress: () => router.push({ pathname: "/finance-goal-progress", params: { id: goal.id } }),
    },
  ];
  if (goal.status === "active")
    actions.push({
      id: "pause",
      label: "Pause goal",
      icon: "clock",
      disabled: pending,
      onPress: () => void change("pause"),
    });
  if (goal.status === "paused")
    actions.push({
      id: "resume",
      label: "Resume goal",
      icon: "refresh",
      disabled: pending,
      onPress: () => void change("resume"),
    });
  if (goal.status !== "completed")
    actions.push({
      id: "complete",
      label: "Mark complete",
      icon: "check",
      disabled: pending,
      onPress: () =>
        confirmChoice({
          title: `Mark ${goal.name} complete?`,
          message:
            "Its target and recorded amount stay as they are. Progress is confirmed for one version of a goal, so it will need confirming again afterwards.",
          cancel: "Cancel",
          accept: "Mark complete",
          onAccept: () => void change("complete"),
        }),
    });
  actions.push({
    id: "remove",
    label: "Remove goal",
    icon: "trash",
    destructive: true,
    disabled: pending,
    onPress: () =>
      confirmChoice({
        title: `Remove ${goal.name}?`,
        message:
          "It leaves your goals. Budget versions that already allocate to it keep their record.",
        cancel: "Keep goal",
        accept: "Remove goal",
        destructive: true,
        onAccept: () => void change("remove"),
      }),
  });
  return actions;
}
const rowActions = ["progress", "pause", "resume", "edit"];
/** What holding a goal in a list does. Finishing and removing one stay on its own page. */
function useGoalHold(goal: FinanceGoal): RowAction[] {
  const actions = useGoalActions(goal);
  return rowActions.flatMap((id) => actions.find((action) => action.id === id) ?? []);
}
function HeldGoalRow({ goal, ...row }: { goal: FinanceGoal } & ComponentProps<typeof FinanceRow>) {
  return <FinanceRow {...row} hold={useGoalHold(goal)} />;
}
function HeldGoalSheetRow({
  goal,
  ...row
}: { goal: FinanceGoal } & ComponentProps<typeof SheetRow>) {
  return <SheetRow {...row} hold={useGoalHold(goal)} />;
}
function GoalActions({ goal }: { goal: FinanceGoal }) {
  const t = useTheme();
  const actions = useGoalActions(goal);
  return <Stack.Screen options={editorActionsOptions("Goal actions", actions, t)} />;
}

/** How far along a goal is, on the same mountain as the goals in Tasks. */
export function goalPicture(
  goal: FinanceGoal | undefined,
  progress: ConfirmedGoalProgress | null,
  today: string | undefined,
  state: "loading" | "failed" | "missing",
): PictureProps {
  const plain = { palette: picturePalette.fog, art: null, artHeight: 44 };
  if (!goal)
    return {
      ...plain,
      ...(state === "loading" && { palette: picturePalette.checking, waiting: true }),
      title: {
        loading: "Finding your goal",
        failed: "I couldn’t load this goal",
        missing: "This goal is gone",
      }[state],
      detail: state === "missing" ? "It may have been removed." : undefined,
    };
  const title = goalTitle(goal, today);
  const target = wholeMoney(
    goal.targetAmount,
    progress?.currency ?? goal.planningEvidence?.currencyCode,
  );
  const left = goal.deadline && today ? timeLeft(goal.deadline, today) : null;
  const running = goal.status === "active" && goal.deadline && today;
  const when = !running
    ? ""
    : left === null
      ? `. The date was ${goalDay(goal.deadline as string, today)}.`
      : left === "today" || left === "tomorrow"
        ? `. The date is ${left}.`
        : `, with ${left} left`;
  if (!progress)
    return {
      ...plain,
      titleSize: "small",
      title,
      figure: target,
      detail: "Say what you have so far, and I’ll show how far along it is.",
    };
  const reached = progress.amount >= goal.targetAmount;
  // Rounding up must not call a goal reached before it is.
  const percent = Math.min(99, progress.percent ?? 0);
  return {
    palette: picturePalette.summit,
    titleSize: "small",
    title,
    figure: wholeMoney(progress.amount, progress.currency),
    detail: reached ? `You reached ${target}` : `${percent}% of the way to ${target}${when}`,
    art: (
      <Summit
        id={goal.id}
        share={reached ? 1 : progress.amount / goal.targetAmount}
        you={reached ? undefined : `${percent}%`}
        summit={
          target.length > 9
            ? shortAmount(goal.targetAmount, progress.currency === "USD" ? "$" : null)
            : target
        }
      />
    ),
    artHeight: summitHeight,
  };
}

/** One goal on iPhone: what is saved, how far that is, and what it is aimed at. */
function GoalPicturePage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { query, owner, today } = useGoals();
  const goal = query.data?.data.find((item) => item.id === id && item.status !== "removed");
  const progress = goal ? confirmedProgress(goal, owner, today) : null;
  const menu = useGoalActions(goal);
  const edit = () => router.push({ pathname: "/finance-goal-edit", params: { id: goal?.id } });
  const exact = progress && formatMoney(progress.amount, progress.currency);
  return (
    <PushedPage title="Goal" menu={menu} parent="/finances/plan">
      <PictureScreen
        tabBar={false}
        refreshScope={financeReads}
        picture={goalPicture(
          goal,
          progress,
          today,
          query.isPending ? "loading" : query.isError ? "failed" : "missing",
        )}
      >
        <ReadState query={query}>
          {goal && (
            <SheetRows>
              <SheetRow
                title={progress ? "Update what you have" : "Say what you have so far"}
                detail={
                  progress
                    ? `${progress.byAgent ? "Your agent recorded" : "You confirmed"} ${exact} on ${goalDate(progress.asOf)}`
                    : null
                }
                leading={<IconTile icon="refresh" tone={moneyTone.green} />}
                onPress={() =>
                  router.push({ pathname: "/finance-goal-progress", params: { id: goal.id } })
                }
              />
              <SheetRow
                title={goal.deadline ? `By ${goalDate(goal.deadline)}` : "No date yet"}
                leading={<IconTile icon="calendar" tone={moneyTone.blue} />}
                accessibilityHint="Edit this goal"
                onPress={edit}
              />
              <SheetRow
                title={`${goalPriorities.find((item) => item.value === goal.priority)?.label} priority`}
                leading={<IconTile icon="star" tone={moneyTone.gold} />}
                accessibilityHint="Edit this goal"
                onPress={edit}
              />
              {goal.status !== "active" && (
                <SheetRow
                  title={goalStatusLabel(goal.status)}
                  leading={
                    <IconTile
                      icon={goal.status === "completed" ? "save" : "clock"}
                      tone={moneyTone.gray}
                    />
                  }
                />
              )}
            </SheetRows>
          )}
        </ReadState>
      </PictureScreen>
    </PushedPage>
  );
}

/** One goal: its confirmed progress, target, deadline, priority and status. */
export function FinanceGoalScreen() {
  return hasPictures ? <GoalPicturePage /> : <GoalPage />;
}
function GoalPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { query, owner, today } = useGoals();
  const goal = query.data?.data.find((item) => item.id === id && item.status !== "removed");
  const progress = goal ? confirmedProgress(goal, owner, today) : null;
  return (
    <>
      <Stack.Screen options={{ title: "Goal" }} />
      <ReadState query={query}>
        {goal ? (
          <FinanceScreen title={goal.name}>
            <GoalActions goal={goal} />
            {progress ? (
              <Metric
                label="Confirmed progress"
                value={formatMoney(progress.amount, progress.currency)}
                hint={`${progress.percent == null ? "" : `${progress.percent}% of ${goalTarget(goal, progress)} · `}${progress.byAgent ? "Recorded by your agent" : "Your statement"} as of ${goalDate(progress.asOf)}`}
              />
            ) : (
              <Card>
                <Copy>Progress not confirmed</Copy>
                <Copy secondary>
                  Progress is your own statement of where this goal stands, and it applies to one
                  version of the goal. Use Confirm progress in the actions menu to record it.
                </Copy>
              </Card>
            )}
            <Card rows>
              <FinanceRow
                centered
                title="Target"
                value={goalTarget(goal, progress)}
                icon="target"
              />
              <FinanceRow
                centered
                title="Deadline"
                value={goal.deadline ? goalDate(goal.deadline) : "None"}
                icon="calendar"
              />
              <FinanceRow
                centered
                title="Priority"
                value={goalPriorities.find((item) => item.value === goal.priority)?.label}
                icon="star"
              />
              <FinanceRow
                centered
                title="Status"
                value={goalStatusLabel(goal.status)}
                icon="info"
              />
            </Card>
          </FinanceScreen>
        ) : (
          <FinanceScreen title="Goal">
            <Copy secondary>This goal is unavailable.</Copy>
          </FinanceScreen>
        )}
      </ReadState>
    </>
  );
}
