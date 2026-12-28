import { type HabitDay, habitKindSchema, type TrackedHabit } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppToaster } from "../../components/app-toaster";
import { editorDismissOptions, editorOppositeActionsOptions } from "../../components/editor-header";
import { Actions } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import { SectionNote } from "../../components/forms/section-content";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { Icon } from "../../components/icons";
import { hasPictures } from "../../components/picture-chrome";
import { RowPressable } from "../../components/row-pressable";
import { leaveTo } from "../../navigation/leave-to";
import { spacing, touchTarget, useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { standardColor } from "../appearance/look-colors";
import { LookButton } from "../appearance/look-editor";
import { useTaskAction, useTaskApi } from "./data";
import { FormSave, FormSaveSpace } from "./form-save";
import { useHabitLog, useHabits } from "./habit-data";
import {
  canTime,
  dayAmount,
  dayLabel,
  dayMinutes,
  habitChanges,
  habitDraft,
  habitKinds,
  habitProgress,
  habitToday,
  newHabit,
  parseAmount,
  sessionLengths,
} from "./habit-logic";
import { HabitTimer } from "./habit-timer";
import { NewHabit } from "./new-habit-page";
import { Action, Choice, Field, FormBody, Section, State, TitleField, ToggleRow } from "./ui";

const days = [1, 2, 3, 4, 5, 6, 7].map((value) => ({
  value: String(value),
  label: value === 7 ? "Every day" : value === 1 ? "1 day a week" : `${value} days a week`,
}));

export function HabitEditorScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const query = useHabits();
  const habit = query.data?.habits.find((item) => item.id === id);
  if (id && !habit)
    return (
      <>
        <Stack.Screen
          options={{
            title: "Habit",
            ...editorDismissOptions({ label: "Close", onPress: () => leaveTo("/tasks/habits") }),
          }}
        />
        <State
          loading={query.isPending}
          retry={query.isError ? () => void query.refetch() : undefined}
          empty="This habit is unavailable."
        />
        <AppToaster editor />
      </>
    );
  return !id && hasPictures ? <NewHabit /> : <HabitForm key={id ?? "new"} habit={habit} />;
}

function HabitForm({ habit }: { habit?: TrackedHabit | undefined }) {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  const [newId] = useState(randomUUID);
  // Keep the revision paired with the draft; logging a day does not change either.
  const [opened, setOpened] = useState(habit);
  const look = useRecordLook("habit", opened?.id);
  const [draft, setDraft] = useState(() => habitDraft(habit));
  const change = (patch: Partial<typeof draft>) => setDraft((now) => ({ ...now, ...patch }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(habitDraft(opened));
  const leave = useDirtyDismiss(dirty, action.pending);
  const close = () => {
    leave();
    leaveTo("/tasks/habits");
  };
  const ready =
    !!draft.name.trim() && (draft.kind !== "quantity" || !!opened || !!draft.unit.trim());
  const save = () =>
    void action.run(
      "Saving…",
      () =>
        opened
          ? api.updateHabit(opened.id, habitChanges(opened, draft))
          : api.createHabit(newHabit(newId, draft)).then(async (created) => {
              await look.saveFor(created.id);
              return created;
            }),
      close,
      undefined,
      (saved) => ({
        message: saved.nextDaysPerWeek ? "Saved. The new target starts Monday." : "Habit saved",
      }),
    );
  const set = (patch: { paused?: boolean; archived?: boolean }, message: string) => {
    if (!opened) return;
    void action.run(
      "Saving…",
      () => api.updateHabit(opened.id, { expectedRevision: opened.revision, ...patch }),
      (saved) => (patch.archived ? close() : setOpened(saved)),
      undefined,
      () => ({ message }),
      patch.archived
        ? (saved) =>
            api.updateHabit(saved.id, { expectedRevision: saved.revision, archived: false })
        : undefined,
    );
  };
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: opened ? "Habit" : "New habit",
          gestureEnabled: !dirty,
          ...editorDismissOptions({
            label: dirty ? "Cancel" : "Close",
            disabled: action.pending,
            onPress: () => leaveTo("/tasks/habits"),
          }),
          ...editorOppositeActionsOptions(
            "Habit actions",
            opened
              ? [
                  {
                    id: "archive",
                    label: "Archive habit",
                    icon: "archive" as const,
                    disabled: action.pending || dirty,
                    onPress: () => set({ archived: true }, "Habit archived"),
                  },
                ]
              : [],
            t,
          ),
        }}
      />
      <FormBody>
        <Section>
          <TitleField
            label="Habit"
            autoFocus={!opened}
            leading={
              <LookButton
                record={look}
                name={draft.name}
                fallback="refresh"
                standard={opened && { color: standardColor(opened.id) }}
                describe="Twenty minutes outside, any pace."
                disabled={action.pending}
              />
            }
            placeholder="Walk"
            value={draft.name}
            onChangeText={(name) => change({ name })}
            maxLength={200}
          />
        </Section>
        {habit && <HabitTimer habit={habit} />}
        {habit && !habit.archived && <WeekSection habit={habit} />}
        <Section>
          <Choice
            label="How often"
            icon="refresh"
            value={String(draft.daysPerWeek)}
            options={days}
            onChange={(value) => change({ daysPerWeek: Number(value) })}
          />
          {!opened && (
            <Choice
              label="How you log it"
              icon="check"
              value={draft.kind}
              options={habitKinds}
              onChange={(value) => change({ kind: habitKindSchema.parse(value) })}
            />
          )}
          {!opened && (draft.kind === "count" || draft.kind === "quantity") && (
            <Field
              label="Unit"
              placeholder={draft.kind === "count" ? "pages" : "miles"}
              value={draft.unit}
              onChangeText={(unit) => change({ unit })}
              maxLength={40}
            />
          )}
        </Section>
        {opened && (
          <Section>
            <ToggleRow
              label="Paused"
              detail="No suggestions while paused. Your entries stay."
              value={opened.paused}
              disabled={action.pending}
              onChange={(paused) => set({ paused }, paused ? "Habit paused" : "Habit resumed")}
            />
          </Section>
        )}
        <MoreOptions open={!!draft.cue || draft.sessionMinutes !== habitDraft().sessionMinutes}>
          <Section>
            <Field
              label="When"
              icon="clock"
              placeholder="After lunch"
              value={draft.cue}
              onChangeText={(cue) => change({ cue })}
              maxLength={240}
            />
            <Choice
              label="Time to plan"
              icon="calendar"
              value={String(draft.sessionMinutes)}
              options={[...new Set([...sessionLengths, draft.sessionMinutes])]
                .sort((a, b) => a - b)
                .map((value) => ({ value: String(value), label: `${value} minutes` }))}
              onChange={(value) => change({ sessionMinutes: Number(value) })}
            />
            {!opened && (
              <ToggleRow
                label="Private"
                detail="Agents never see a private habit. This can’t be changed later."
                value={draft.sensitive}
                onChange={(sensitive) => change({ sensitive })}
              />
            )}
          </Section>
        </MoreOptions>
      </FormBody>
      <FormSaveSpace always />
      <FormSave
        label={opened ? "Save changes" : "Add habit"}
        disabled={!dirty || !ready || action.pending}
        onPress={save}
      />
      <AppToaster editor />
    </View>
  );
}

/** This week's days. An earlier day is logged on purpose, by choosing it. */
function WeekSection({ habit }: { habit: TrackedHabit }) {
  const entries = useHabitLog();
  const today = habitToday(habit)?.date;
  const [chosen, setChosen] = useState<string>();
  const [amount, setAmount] = useState("");
  const past = habit.week.days.filter((day) => day.state !== "upcoming").reverse();
  const parsed = parseAmount(amount);
  const tooLong = canTime(habit) && parsed !== null && parsed > dayMinutes;
  const value = tooLong ? null : parsed;
  const amounts = habit.kind !== "yes_no";
  const openDate = chosen ?? (amounts ? today : undefined);
  return (
    <Section title={`This week, ${habitProgress(habit)} days`}>
      {past.map((day) => (
        <View key={day.date}>
          <DayRow
            habit={habit}
            day={day}
            label={day.date === today ? "Today" : dayLabel(day.date)}
            disabled={entries.pending}
            onPress={() => {
              if (amounts) setChosen(day.date === openDate ? "" : day.date);
              else if (day.entries[0]) void entries.remove(habit, day.entries[0]);
              else void entries.log(habit, day, true);
            }}
          />
          {amounts && day.date === openDate && (
            <View style={{ paddingBottom: spacing.sm }}>
              {day.entries.map((entry) => (
                <EntryRow
                  key={entry.id}
                  label={dayAmount(habit, { ...day, entries: [entry] })}
                  disabled={entries.pending}
                  onRemove={() => void entries.remove(habit, entry)}
                />
              ))}
              <Field
                label={habit.unit ? `Add ${habit.unit}` : "Add"}
                keyboardType="numeric"
                placeholder="20"
                value={amount}
                onChangeText={setAmount}
              />
              {tooLong && <SectionNote>A day has 1,440 minutes.</SectionNote>}
              <Actions>
                <Action
                  label="Log"
                  accessibilityLabel={`Log ${amount || "an amount"} for ${dayLabel(day.date)}`}
                  disabled={value === null || entries.pending}
                  onPress={() => {
                    if (value !== null) void entries.log(habit, day, value, () => setAmount(""));
                  }}
                />
              </Actions>
            </View>
          )}
        </View>
      ))}
    </Section>
  );
}

function DayRow({
  habit,
  day,
  label,
  disabled,
  onPress,
}: {
  habit: TrackedHabit;
  day: HabitDay;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const logged = day.entries.length > 0;
  return (
    <RowPressable
      accessibilityRole={habit.kind === "yes_no" ? "checkbox" : "button"}
      accessibilityLabel={label}
      accessibilityValue={{ text: dayAmount(habit, day) }}
      accessibilityState={{ disabled, checked: logged }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        paddingHorizontal: spacing.lg,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        opacity: disabled || pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ flex: 1, color: t.ink, fontSize: 17 }}>{label}</Text>
      <Text style={{ color: t.secondary, fontSize: 15 }}>
        {logged || habit.kind !== "yes_no" ? dayAmount(habit, day) : ""}
      </Text>
      {logged && <Icon name="check" size={20} color={t.secondary} />}
    </RowPressable>
  );
}

function EntryRow({
  label,
  disabled,
  onRemove,
}: {
  label: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: spacing.lg }}>
      <Text style={{ flex: 1, color: t.secondary, fontSize: 15 }}>{label}</Text>
      <Action
        label="Remove"
        accessibilityLabel={`Remove ${label}`}
        disabled={disabled}
        onPress={onRemove}
      />
    </View>
  );
}
