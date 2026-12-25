import type { Goal, GoalLink, GoalLinkKind } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppToaster } from "../../components/app-toaster";
import { editorDismissOptions, editorOppositeActionsOptions } from "../../components/editor-header";
import { MoreOptions } from "../../components/forms/more-options";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { Icon, type IconName } from "../../components/icons";
import { hasPictures } from "../../components/picture-chrome";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { standardColor } from "../appearance/look-colors";
import { LookButton } from "../appearance/look-editor";
import { useTaskApi, useTaskResources } from "./data";
import { DateField } from "./date-field";
import { FormSave, FormSaveSpace } from "./form-save";
import { useGoalActions, useGoals, useMoneyGoals } from "./goal-data";
import {
  type GoalDraft,
  goalDraft,
  goalEdits,
  goalReady,
  horizonOptions,
  newGoal,
  priorityOptions,
} from "./goal-logic";
import { useHabits } from "./habit-data";
import { NewGoal } from "./new-goal-page";
import { SearchableChoice } from "./searchable-choice";
import {
  Action,
  Choice,
  confirm,
  Field,
  FormBody,
  Section,
  State,
  TitleField,
  ToggleRow,
} from "./ui";

export function GoalEditorScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useGoals();
  const goal = query.data?.find((item) => item.id === id);
  if (id && !goal)
    return (
      <>
        <Stack.Screen
          options={{
            title: "Goal",
            ...editorDismissOptions({ label: "Close", onPress: () => router.back() }),
          }}
        />
        <State
          loading={query.isPending}
          retry={query.isError ? () => void query.refetch() : undefined}
          empty="This goal is unavailable."
        />
        <AppToaster editor />
      </>
    );
  return !id && hasPictures ? <NewGoal /> : <GoalForm key={id ?? "new"} goal={goal} />;
}

function GoalForm({ goal }: { goal?: Goal | undefined }) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useGoalActions();
  const [newId] = useState(randomUUID);
  // The draft is compared with what was opened, so a refresh never becomes an edit.
  const [opened] = useState(goal);
  const look = useRecordLook("goal", opened?.id);
  const [draft, setDraft] = useState(() => goalDraft(opened));
  const change = (patch: Partial<GoalDraft>) => setDraft((now) => ({ ...now, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(goalDraft(opened));
  const leave = useDirtyDismiss(dirty, action.pending);
  const close = () => {
    leave();
    router.back();
  };
  const save = () =>
    void action.run(
      "Saving…",
      async () => {
        if (!opened) {
          const created = await api.createGoal(newGoal(newId, draft));
          await look.saveFor(created.id);
          return created;
        }
        const edits = goalEdits(opened, draft);
        return Object.keys(edits).length ? api.updateGoal(opened.id, edits) : opened;
      },
      close,
      undefined,
      () => ({ message: "Goal saved" }),
    );
  const setStatus = (status: Goal["status"], message: string) => {
    if (!opened) return;
    const before = goal?.status ?? opened.status;
    void action.run(
      "Saving…",
      () => api.updateGoal(opened.id, { status }),
      close,
      undefined,
      () => ({ message }),
      () => api.updateGoal(opened.id, { status: before }),
    );
  };
  const remove = () =>
    confirm(
      "Delete this goal?",
      "Its projects, habits and tasks stay. This can’t be undone.",
      () => {
        if (!opened) return;
        void action.run(
          "Deleting…",
          () => api.deleteGoal(opened.id),
          close,
          undefined,
          () => ({ message: "Goal deleted" }),
        );
      },
      true,
    );
  const status = goal?.status ?? "active";
  const blocked = action.pending || dirty;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: opened ? "Goal" : "New goal",
          gestureEnabled: !dirty,
          ...editorDismissOptions({
            label: dirty ? "Cancel" : "Close",
            disabled: action.pending,
            onPress: () => router.back(),
          }),
          ...editorOppositeActionsOptions(
            "Goal actions",
            opened
              ? [
                  ...(status === "active"
                    ? [
                        {
                          id: "complete",
                          label: "Mark complete",
                          icon: "check" as const,
                          disabled: blocked,
                          onPress: () => setStatus("completed", "Goal completed"),
                        },
                        {
                          id: "pause",
                          label: "Pause goal",
                          icon: "clock" as const,
                          disabled: blocked,
                          onPress: () => setStatus("paused", "Goal paused"),
                        },
                      ]
                    : [
                        {
                          id: "resume",
                          label: "Make active",
                          icon: "refresh" as const,
                          disabled: blocked,
                          onPress: () => setStatus("active", "Goal active again"),
                        },
                      ]),
                  {
                    id: "delete",
                    label: "Delete goal",
                    icon: "trash" as const,
                    destructive: true,
                    disabled: blocked,
                    onPress: remove,
                  },
                ]
              : [],
            t,
          ),
        }}
      />
      <FormBody>
        <Section title={opened ? undefined : "What do you want?"}>
          <TitleField
            label="Goal"
            autoFocus={!opened}
            leading={
              <LookButton
                record={look}
                name={draft.title}
                fallback="target"
                standard={opened && { color: standardColor(opened.id) }}
                disabled={action.pending}
              />
            }
            placeholder="Run a 10K"
            value={draft.title}
            onChangeText={(title) => change({ title })}
            maxLength={240}
          />
        </Section>
        <Section>
          <DateField
            dateOnly
            label="By when"
            value={draft.targetDate}
            onChange={(targetDate) => change({ targetDate })}
          />
          <ToggleRow
            label="Measure it"
            detail="How you’ll know. A direction is fine without one."
            value={draft.measured}
            onChange={(measured) => change({ measured })}
          />
          {draft.measured && (
            <Field
              label="Target"
              placeholder="10"
              keyboardType="numbers-and-punctuation"
              value={draft.target}
              onChangeText={(target) => change({ target })}
            />
          )}
          {draft.measured && (
            <Field
              label="Unit"
              placeholder="km"
              value={draft.unit}
              onChangeText={(unit) => change({ unit })}
              maxLength={40}
            />
          )}
        </Section>
        <MoreOptions open={!!opened && !!(draft.description || draft.measured)}>
          <Section>
            <Field
              label="Why it matters"
              placeholder="Keep up with the kids"
              value={draft.description}
              onChangeText={(description) => change({ description })}
              multiline
              maxLength={10000}
            />
            {draft.measured && (
              <Field
                label="Started at"
                placeholder="0"
                keyboardType="numbers-and-punctuation"
                value={draft.baseline}
                onChangeText={(baseline) => change({ baseline })}
              />
            )}
            {draft.measured && (
              <Field
                label="Now"
                placeholder={draft.baseline || "0"}
                keyboardType="numbers-and-punctuation"
                value={draft.current}
                onChangeText={(current) => change({ current })}
              />
            )}
            <Choice
              label="Timeframe"
              icon="calendar"
              value={draft.horizon}
              options={horizonOptions}
              onChange={(horizon) => change({ horizon })}
            />
            <Choice
              label="Priority"
              value={draft.priority}
              options={priorityOptions}
              onChange={(value) => change({ priority: value as Goal["priority"] })}
            />
          </Section>
        </MoreOptions>
        {goal && <Connections goal={goal} />}
      </FormBody>
      <FormSaveSpace always />
      <FormSave
        label={opened ? "Save changes" : "Add goal"}
        disabled={!dirty || !goalReady(draft) || action.pending}
        onPress={save}
      />
      <AppToaster editor />
    </View>
  );
}

const kinds: Record<GoalLinkKind, { label: string; icon: IconName }> = {
  project: { label: "Project", icon: "target" },
  habit: { label: "Habit", icon: "refresh" },
  task: { label: "Task", icon: "check" },
  parent: { label: "Part of", icon: "views" },
  motive: { label: "Motive", icon: "star" },
  finance_goal: { label: "Money goal", icon: "finances" },
};

/** What moves this goal. Each connection saves on its own and leaves the record itself alone. */
function Connections({ goal }: { goal: Goal }) {
  const api = useTaskApi();
  const action = useGoalActions();
  const goals = useGoals();
  const habits = useHabits();
  const money = useMoneyGoals();
  const { projects } = useTaskResources();
  const motives = useQuery({
    queryKey: ["tasks", "motives"],
    queryFn: () => api.listMotives(),
  });
  const tasks = useQuery({
    queryKey: ["tasks", "goal-tasks"],
    queryFn: async () => (await api.listTasks({ lifecycle: "open", limit: 100 })).items,
  });
  const linked = new Set(goal.links.map((link) => link.targetId));
  const row = (record: { id: string }, label: string) => ({ value: record.id, label });
  const options: Record<GoalLinkKind, { value: string; label: string }[]> = {
    project: (projects.data ?? [])
      .filter(
        (item) => item.lifecycle === "open" && item.availability === "active" && !item.deletedAt,
      )
      .map((item) => row(item, item.name)),
    habit: (habits.data?.habits ?? [])
      .filter((item) => !item.archived)
      .map((item) => row(item, item.name)),
    task: (tasks.data ?? []).map((item) => row(item, item.title)),
    parent: (goals.data ?? [])
      .filter((item) => item.id !== goal.id && item.status !== "completed")
      .map((item) => row(item, item.title)),
    motive: (motives.data ?? [])
      .filter((item) => item.isActive)
      .map((item) => row(item, item.title)),
    finance_goal: (money.data ?? [])
      .filter((item) => item.status !== "completed")
      .map((item) => row(item, item.name)),
  };
  const open = (Object.keys(kinds) as GoalLinkKind[])
    .map((kind) => ({
      kind,
      choices: options[kind].filter((option) => !linked.has(option.value)),
    }))
    .filter(({ choices }) => choices.length > 0);
  return (
    <>
      {goal.links.length > 0 && (
        <Section title="Connected">
          {goal.links.map((link) => (
            <ConnectedRow
              key={`${link.kind}:${link.targetId}`}
              link={link}
              disabled={action.pending}
              onRemove={() => void action.unlink(goal, link)}
            />
          ))}
        </Section>
      )}
      {open.length > 0 && (
        <Section title="Connect">
          {open.map(({ kind, choices }) => (
            <SearchableChoice
              key={kind}
              label={kinds[kind].label}
              icon={kinds[kind].icon}
              value=""
              options={choices}
              disabled={action.pending}
              onChange={(targetId) => {
                const chosen = choices.find((choice) => choice.value === targetId);
                if (chosen) void action.link(goal, { kind, targetId }, chosen.label);
              }}
            />
          ))}
        </Section>
      )}
    </>
  );
}

function ConnectedRow({
  link,
  disabled,
  onRemove,
}: {
  link: GoalLink;
  disabled: boolean;
  onRemove: () => void;
}) {
  const t = useTheme();
  const { label, icon } = kinds[link.kind];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        minHeight: touchTarget,
        paddingLeft: spacing.lg,
      }}
    >
      <Icon name={icon} size={20} color={t.secondary} />
      <View style={{ flex: 1, minWidth: 0, paddingVertical: spacing.sm }}>
        <Text style={{ color: t.ink, fontSize: 17 }}>{link.title}</Text>
        <Text style={{ color: t.secondary, fontSize: 13 }}>{label}</Text>
      </View>
      <Action
        label="Remove"
        accessibilityLabel={`Disconnect ${link.title}`}
        disabled={disabled}
        onPress={onRemove}
      />
    </View>
  );
}
