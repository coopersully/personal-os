import {
  createGoalInputSchema,
  createMotiveInputSchema,
  type Goal,
  type Motive,
  updateGoalInputSchema,
  updateMotiveInputSchema,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { SectionItem, SectionNote } from "../../components/forms/form-rows";
import { FloatingAdd, FormSave } from "../../components/forms/form-save";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { Icon } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import { leaveTo } from "../../navigation/leave-to";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useSettingsRefresh } from "../settings/data";
import { SettingsViewSwitcher } from "../settings/view-switcher";
import { conflictingGoal, GoalConflict } from "./conflict";
import { Action, confirmDelete, Field, ReadState, Section, ToggleRow } from "./controls";
import { goalChanges, motiveChanges, personalDraft, saveFailureReason } from "./logic";
export function GoalsSettingsScreen() {
  return <GoalsSettings />;
}
/** Goals and motives; the browser's completed outcomes page opens on the Completed tab. */
export function GoalsSettings({ initialTab = "goals" }: { initialTab?: "goals" | "completed" }) {
  const { state } = useAuth();
  return <GoalsHome key={state.user?.id} initialTab={initialTab} />;
}
function GoalsHome({ initialTab }: { initialTab: "goals" | "completed" }) {
  const t = useTheme();
  const { state, session } = useAuth();
  const key = ["personal-goals", state.user?.id];
  const api = session.api();
  const goals = useQuery({
    queryKey: [...key, "goals"],
    queryFn: () => api.listGoals(),
    enabled: !!state.user,
  });
  const motives = useQuery({
    queryKey: [...key, "motives"],
    queryFn: () => api.listMotives(),
    enabled: !!state.user,
  });
  const { refresh } = useSettingsRefresh(
    [
      [...key, "goals"],
      [...key, "motives"],
    ],
    [() => goals.refetch({ throwOnError: true }), () => motives.refetch({ throwOnError: true })],
    "Goals and motives refreshed",
  );
  const [tab, setTab] = useState<string>(initialTab);
  const visibleGoals = (goals.data ?? []).filter((g) =>
    tab === "completed" ? g.status === "completed" : g.status !== "completed",
  );
  // A failed read keeps its cached rows but never claims the list is empty.
  const read = tab === "motives" ? motives : goals;
  const count = tab === "motives" ? (motives.data?.length ?? 0) : visibleGoals.length;
  return (
    <View style={{ flex: 1 }}>
      <Screen onRefresh={refresh}>
        <Stack.Screen options={{ title: "Goals & Motives" }} />
        <SettingsViewSwitcher
          value={tab}
          options={[
            { label: "Goals", value: "goals", icon: "target" },
            { label: "Completed", value: "completed", icon: "history" },
            { label: "Motives", value: "motives", icon: "star" },
          ]}
          onChange={setTab}
        />
        <View style={{ height: spacing.lg }} />

        <ReadState
          pending={tab === "motives" ? motives.isPending : goals.isPending}
          error={tab === "motives" ? motives.isError : goals.isError}
          retry={() => void (tab === "motives" ? motives.refetch() : goals.refetch())}
        />
        {(count > 0 || read.isSuccess) && (
          <Section>
            {tab === "motives"
              ? motives.data?.map((record) => (
                  <SectionItem key={record.id}>
                    <RecordRow
                      leading={<Icon name="target" color={t.secondary} />}
                      title={record.title}
                      subtitle={record.detail ?? undefined}
                      subtitleLines={2}
                      value={record.isActive ? "Active" : "Paused"}
                      onPress={() =>
                        router.push({
                          pathname: "/settings/goals/edit",
                          params: { kind: "motive", id: record.id },
                        })
                      }
                    />
                  </SectionItem>
                ))
              : visibleGoals.map((record) => (
                  <SectionItem key={record.id}>
                    <RecordRow
                      leading={<Icon name="target" color={t.secondary} />}
                      title={record.title}
                      subtitle={record.description ?? undefined}
                      subtitleLines={2}
                      value={`${record.progress}%`}
                      onPress={() =>
                        router.push({
                          pathname: "/settings/goals/edit",
                          params: { kind: "goal", id: record.id },
                        })
                      }
                    />
                  </SectionItem>
                ))}
            {count === 0 && (
              <SectionNote>No {tab === "completed" ? "completed outcomes" : tab} yet.</SectionNote>
            )}
          </Section>
        )}
      </Screen>
      <FloatingAdd
        label={`Add ${tab === "motives" ? "motive" : "goal"}`}
        onPress={() =>
          router.push({
            pathname: "/settings/goals/edit",
            params: { kind: tab === "motives" ? "motive" : "goal" },
          })
        }
      />
    </View>
  );
}
export function GoalEditorScreen() {
  const { kind: rawKind, id } = useLocalSearchParams<{ kind?: string; id?: string }>();
  const kind = rawKind === "motive" ? "motive" : "goal";
  const { state, session } = useAuth();
  const client = useQueryClient();
  const key = ["personal-goals", state.user?.id];
  const records = useQuery({
    queryKey: [...key, kind === "goal" ? "goals" : "motives"],
    queryFn: async () =>
      kind === "goal" ? session.api().listGoals() : session.api().listMotives(),
    enabled: !!state.user && !!id,
  });
  if (id && !records.data)
    return (
      <Screen>
        <ReadState
          pending={records.isPending}
          error={records.isError}
          retry={() => void records.refetch()}
        />
      </Screen>
    );
  const record = records.data?.find((record) => record.id === id);
  if (id && !record)
    return (
      <Screen>
        <Section>
          <SectionNote>Record unavailable.</SectionNote>
        </Section>
      </Screen>
    );
  return (
    <PersonalEditor
      key={`${state.user?.id}:${kind}:${id}`}
      kind={kind}
      record={record}
      close={() => leaveTo("/settings/goals")}
      refresh={async () => {
        // Tasks keeps its own copy of the same goals and motives.
        for (const list of ["goals", "motives"])
          void client.invalidateQueries({ queryKey: ["tasks", list] });
        await client.invalidateQueries({ queryKey: key });
      }}
    />
  );
}
function PersonalEditor({
  kind,
  record: openedRecord,
  close,
  refresh,
}: {
  kind: "goal" | "motive";
  record?: Goal | Motive;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const { session, state } = useAuth();
  // Keep the reviewed snapshot aligned with this draft for the whole editing session.
  // Query refreshes must never turn untouched fields into outgoing patches.
  const [record, setRecord] = useState(() => (openedRecord ? { ...openedRecord } : undefined));
  const [draft, setDraft] = useState(() => personalDraft(record));
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const [latest, setLatest] = useState<Goal>();
  const intent = useRef<ReturnType<typeof createGoalInputSchema.parse> | null>(null);
  const goal = record && "progress" in record ? record : undefined;
  const patch = goalChanges(draft, goal);
  const completed = goal && (patch.status ?? goal.status) === "completed";
  const dirty = goal
    ? Object.keys(patch).length > 0
    : JSON.stringify(draft) !== JSON.stringify(personalDraft(record));
  function review(next: Goal, keep: boolean) {
    const values = personalDraft(next);
    if (keep) {
      // A create can have committed before the response was lost. Compare with that
      // submission so untouched defaults cannot replace edits made on another device.
      const edits =
        !goal && intent.current
          ? goalChanges(draft, { ...intent.current, status: "active" })
          : patch;
      if (edits.title !== undefined) values.title = draft.title;
      if (edits.description !== undefined) values.detail = draft.detail;
      if (edits.targetDate !== undefined) values.targetDate = draft.targetDate;
      if (goal && patch.progress !== undefined && !next.measure) values.progress = draft.progress;
      if (goal && patch.status !== undefined && !next.measure) values.active = draft.active;
    }
    setRecord(next);
    setDraft(values);
    setLatest(undefined);
  }
  const permitDismiss = useDirtyDismiss(dirty, pending);
  const change = (patch: Partial<typeof draft>) => {
    if (lock.current) return;
    setDraft((current) => ({ ...current, ...patch }));
  };
  const run = async (remove = false) => {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    const id = actionToast(remove ? "Deleting…" : "Saving…").loading();
    try {
      const api = session.api();
      if (remove && record) {
        if (kind === "goal") await api.deleteGoal(record.id, record.updatedAt);
        else await api.deleteMotive(record.id);
      } else if (kind === "goal") {
        if (record)
          await api.updateGoal(record.id, {
            ...updateGoalInputSchema.parse(patch),
            expectedUpdatedAt: record.updatedAt,
          });
        else {
          const input = createGoalInputSchema.parse({
            ...patch,
            id: intent.current?.id ?? randomUUID(),
          });
          // A lost response leaves this exact attempt outstanding. Never silently issue a second create.
          intent.current ??= input;
          if (JSON.stringify(input) !== JSON.stringify(intent.current)) {
            const saved = (await api.listGoals()).find((g) => g.id === input.id);
            if (saved) {
              setLatest(saved);
              throw new Error("The first goal was saved. Review your latest changes.");
            }
            intent.current = input;
          }
          await api.createGoal(intent.current);
        }
      } else if (record)
        await api.updateMotive(
          record.id,
          updateMotiveInputSchema.parse(motiveChanges(draft, record as Motive)),
        );
      else await api.createMotive(createMotiveInputSchema.parse(motiveChanges(draft)));
      actionToast(remove ? "Record deleted" : "Changes saved").success({ id });
      void refresh();
      permitDismiss();
      close();
    } catch (error) {
      if (kind === "goal") {
        const saved = await conflictingGoal(error, goal?.id ?? intent.current?.id, () =>
          session.api().listGoals(),
        );
        if (saved) setLatest(saved);
      }
      actionToast(remove ? "Couldn’t delete this" : "Couldn’t save your changes").error({
        id,
        description: saveFailureReason(error),
      });
    } finally {
      lock.current = false;
      setPending(false);
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: record
            ? `Edit ${kind === "goal" ? "Goal" : "Motive"}`
            : `New ${kind === "goal" ? "Goal" : "Motive"}`,
          gestureEnabled: !dirty,
          ...editorDismissOptions({
            label: dirty ? "Cancel" : "Close",
            disabled: pending,
            onPress: close,
          }),
        }}
      />
      <Screen>
        {latest && <GoalConflict latest={latest} review={review} />}
        <Section title="Identity">
          <Field
            disabled={pending}
            label="Title"
            value={draft.title}
            onChange={(title) => change({ title })}
            placeholder={kind === "goal" ? "Learn to swim" : "Make time for family"}
          />
          <Field
            disabled={pending}
            label={kind === "goal" ? "Description" : "Detail"}
            value={draft.detail}
            onChange={(detail) => change({ detail })}
            multiline
          />
        </Section>
        {kind === "goal" && (
          <Section title="Planning">
            <PlanningPicker
              disabled={pending}
              mode="date"
              optional
              timeZone={state.user?.planningTimezone ?? "UTC"}
              label="Target date"
              value={draft.targetDate}
              onChange={(targetDate) => change({ targetDate })}
            />
            {/* A measured goal's progress follows its measure, edited under Tasks. */}
            {record && !("measure" in record && record.measure) && (
              <Field
                disabled={pending}
                label="Progress (%)"
                value={draft.progress}
                onChange={(progress) => change({ progress })}
              />
            )}
          </Section>
        )}
        {record && (
          <Section title="State">
            {completed ? (
              <SectionNote>Completed</SectionNote>
            ) : (
              <ToggleRow
                label="Active"
                value={draft.active}
                onChange={(active) => change({ active })}
                disabled={pending}
              />
            )}
          </Section>
        )}
        {record && (
          <Section>
            <Action
              destructive
              disabled={pending}
              onPress={() => confirmDelete(record.title, () => void run(true))}
            >
              Delete {kind}
            </Action>
          </Section>
        )}
      </Screen>
      <FormSave footer disabled={!dirty || pending || !!latest} onPress={() => void run()} />
    </View>
  );
}
