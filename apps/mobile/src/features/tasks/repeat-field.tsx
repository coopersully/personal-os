import type { TaskRecurrenceRule } from "@personal-os/domain";
import { View } from "react-native";
import { formRow } from "../../components/forms/form-rows";
import { SettingDetail } from "../../components/settings-row-content";
import {
  type RepeatDraft,
  type RepeatPreset,
  repeatPresetOptions,
  repeatSummary,
} from "./repeat-draft";
import { Choice, Field } from "./ui";

/**
 * How a task repeats, with the next three dates spelled out before saving so the person can see
 * what "every month" means for a task due on the 31st.
 */
export function RepeatField({
  draft,
  rule,
  onChange,
  disabled,
}: {
  draft: RepeatDraft;
  rule: TaskRecurrenceRule | null;
  onChange: (draft: RepeatDraft) => void;
  disabled: boolean;
}) {
  const options =
    draft.preset === "custom"
      ? [...repeatPresetOptions, { value: "custom" as const, label: "Custom" }]
      : repeatPresetOptions;
  return (
    <>
      <Choice
        label="Repeat"
        value={draft.preset}
        options={options}
        disabled={disabled}
        onChange={(value) => onChange({ ...draft, preset: value as RepeatPreset })}
      />
      {draft.preset !== "never" && (
        <Field
          label="Repeat every"
          value={draft.interval}
          onChangeText={(interval) => onChange({ ...draft, interval })}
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
