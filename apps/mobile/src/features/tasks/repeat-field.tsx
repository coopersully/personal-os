import type { TaskEditScope, TaskRecurrenceRule } from "@personal-os/domain";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { formRow } from "../../components/forms/form-rows";
import { SettingDetail } from "../../components/settings-row-content";
import {
  type RepeatDraft,
  type RepeatPreset,
  repeatDetails,
  repeatPresetOptions,
  repeatSummary,
} from "./repeat-draft";
import { Choice, Field } from "./ui";

/** Which occurrences an edited repeating task saves to. Shown only once something changed. */
export function RepeatScopeField({
  value,
  onChange,
  disabled,
}: {
  value: TaskEditScope;
  onChange: (value: TaskEditScope) => void;
  disabled: boolean;
}) {
  return (
    <Choice
      label="Apply edits to"
      value={value}
      options={[
        { value: "occurrence", label: "Just this one" },
        { value: "series", label: "This and later ones" },
      ]}
      disabled={disabled}
      onChange={(next) => onChange(next as TaskEditScope)}
    />
  );
}

/**
 * How a task repeats, with the next three dates spelled out before saving so the person can see
 * what "every month" means for a task due on the 31st.
 */
export function RepeatField({
  draft,
  rule,
  problem,
  startsOn,
  onChange,
  disabled,
}: {
  draft: RepeatDraft;
  rule: TaskRecurrenceRule | null;
  problem: string | null;
  /** The day it would first repeat from. */
  startsOn: string | null;
  onChange: (draft: RepeatDraft) => void;
  disabled: boolean;
}) {
  const options =
    draft.preset === "custom"
      ? [...repeatPresetOptions, { value: "custom" as const, label: "Custom" }]
      : repeatPresetOptions;
  const details = startsOn ? repeatDetails(startsOn) : {};
  return (
    <>
      <Choice
        label="Repeat"
        value={draft.preset}
        options={options.map((option) => ({ ...option, detail: details[option.value] }))}
        disabled={disabled}
        onChange={(value) => onChange({ ...draft, preset: value as RepeatPreset })}
      />
      {draft.preset !== "never" && (
        <Field
          label="Repeat every"
          value={draft.interval}
          onChangeText={(interval) => onChange({ ...draft, interval })}
          onBlur={() => {
            if (problem) actionToast(problem).field("Repeat every");
          }}
          keyboardType="number-pad"
          placeholder="1"
          editable={!disabled}
        />
      )}
      {rule && (
        <View style={formRow}>
          <SettingDetail accessibilityLiveRegion="polite">
            {repeatSummary(rule, new Date())}
          </SettingDetail>
        </View>
      )}
    </>
  );
}
