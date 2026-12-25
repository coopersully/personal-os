import { habitKindSchema } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { Text, View } from "react-native";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useLooks, useNewColor, useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { LookPatch } from "../appearance/look-fields";
import { lookIcon, recordLook } from "../appearance/record-icon";
import { BigInput, CreatePage, FieldLabel, MoreLine } from "./create-page";
import { ChoiceRow, InputRow } from "./create-rows";
import { useTaskAction, useTaskApi } from "./data";
import { useHabits } from "./habit-data";
import { habitDraft, habitKinds, newHabit, sessionLengths } from "./habit-logic";
import { RowGroup } from "./page-parts";
import { ToggleRow } from "./ui";

const habitColor = "#d4005a";
const times = ["", "Mornings", "Afternoons", "Evenings"].map((value) => ({
  value,
  label: value || "Any time",
}));
export const timesWords = (days: number) =>
  days === 7 ? "Every day" : days === 1 ? "Once a week" : `${days} times a week`;
/** The day under a finger that is `x` points into seven beads across `width`. */
export const beadAt = (x: number, width: number) =>
  Math.min(7, Math.max(1, Math.ceil((x / Math.max(1, width)) * 7)));

/** Seven beads for a week. Touch one or drag across them. */
function WeekBeads({
  value,
  color,
  onChange,
}: {
  value: number;
  color: string;
  onChange: (value: number) => void;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const move = (x: number) => {
    const next = beadAt(x, width);
    if (width && next !== value) onChange(next);
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="How often"
      accessibilityValue={{ text: timesWords(value) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) =>
        onChange(
          Math.min(7, Math.max(1, value + (nativeEvent.actionName === "increment" ? 1 : -1))),
        )
      }
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      // The page must not scroll away with a finger that is dragging across.
      onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent }) => move(nativeEvent.locationX)}
      onResponderMove={({ nativeEvent }) => move(nativeEvent.locationX)}
      hitSlop={{ top: 6, bottom: 6 }}
    >
      {/* A bead that took the touch itself would measure it from its own edge. */}
      <View pointerEvents="none" style={{ flexDirection: "row", gap: 7 }}>
        {[1, 2, 3, 4, 5, 6, 7].map((day) => (
          <View
            key={day}
            testID={day <= value ? "bead-filled" : "bead-open"}
            style={{
              flex: 1,
              height: 38,
              borderRadius: 19,
              backgroundColor: day <= value ? color : t.surface,
            }}
          />
        ))}
      </View>
    </View>
  );
}

/** A new habit on iPhone: its name and how often. The rest has good defaults. */
export function NewHabit() {
  const t = useTheme();
  const api = useTaskApi();
  const action = useTaskAction();
  const [id] = useState(randomUUID);
  const look = useRecordLook("habit", undefined);
  const [draft, setDraft] = useState(habitDraft);
  const [more, setMore] = useState(false);
  const change = (patch: Partial<typeof draft>) => setDraft((now) => ({ ...now, ...patch }));
  const dirty = look.drafted || JSON.stringify(draft) !== JSON.stringify(habitDraft());
  const leave = useDirtyDismiss(dirty, action.pending);
  const looks = useLooks();
  const others = useHabits({ optional: true }).data?.habits;
  const fresh = useNewColor(
    habitColor,
    others?.map((habit) => recordLook("habit", habit, looks).color ?? habitColor),
  );
  const color = look.look.color ?? fresh;
  const ready = !!draft.name.trim() && (draft.kind !== "quantity" || !!draft.unit.trim());
  const save = () =>
    void action.run(
      "Saving…",
      async () => {
        const created = await api.createHabit(newHabit(id, draft));
        await look.saveFor(created.id, { color });
        return created;
      },
      () => {
        leave();
        leaveTo("/tasks/habits");
      },
      undefined,
      (habit) => ({ message: `${habit.name} started` }),
    );
  return (
    <CreatePage
      title="New habit"
      onClose={() => leaveTo("/tasks/habits")}
      action={{ label: "Start habit", disabled: !ready || action.pending, onPress: save }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <LookButton
          record={look}
          name={draft.name}
          fallback="heart"
          shape="round"
          standard={{ color }}
          describe="Twenty minutes outside, any pace."
          disabled={action.pending}
        >
          <View style={{ minHeight: 44, justifyContent: "center" }}>
            <LookPatch
              round
              size={36}
              color={color}
              icon={lookIcon(look.look, draft.name, "heart")}
            />
          </View>
        </LookButton>
        <BigInput
          label="Habit"
          placeholder="Go for a walk"
          value={draft.name}
          onChangeText={(name) => change({ name })}
          maxLength={200}
        />
      </View>
      <View style={{ gap: 10 }}>
        <FieldLabel label="How often" />
        <WeekBeads
          value={draft.daysPerWeek}
          color={color}
          onChange={(daysPerWeek) => change({ daysPerWeek })}
        />
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {`${timesWords(draft.daysPerWeek)}. Drag to change.`}
        </Text>
      </View>
      <RowGroup>
        <ChoiceRow
          label="Good time"
          icon="clock"
          value={draft.cue}
          options={times}
          onChange={(cue) => change({ cue })}
        />
      </RowGroup>
      {!more && <MoreLine onPress={() => setMore(true)} />}
      {more && (
        <RowGroup>
          <ChoiceRow
            label="How you log it"
            icon="check"
            value={draft.kind}
            options={habitKinds}
            onChange={(kind) => change({ kind: habitKindSchema.parse(kind) })}
          />
          {(draft.kind === "count" || draft.kind === "quantity") && (
            <InputRow
              label="Unit"
              icon="views"
              placeholder={draft.kind === "count" ? "pages" : "miles"}
              value={draft.unit}
              onChangeText={(unit) => change({ unit })}
              maxLength={40}
            />
          )}
          <ChoiceRow
            label="Time to plan"
            icon="calendar"
            value={String(draft.sessionMinutes)}
            options={sessionLengths.map((value) => ({
              value: String(value),
              label: `${value} minutes`,
            }))}
            onChange={(value) => change({ sessionMinutes: Number(value) })}
          />
          <ToggleRow
            label="Private"
            detail="Agents never see a private habit. This can’t be changed later."
            value={draft.sensitive}
            onChange={(sensitive) => change({ sensitive })}
          />
        </RowGroup>
      )}
    </CreatePage>
  );
}
