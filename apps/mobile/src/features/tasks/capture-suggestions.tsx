import { View } from "react-native";
import { formRow } from "../../components/forms/form-rows";
import { SettingLabel } from "../../components/settings-row-content";
import type { CaptureSuggestion } from "./capture-review";
import { Action, Actions, Section } from "./ui";

/**
 * What nohmi read in a new title, one yes or no at a time. Using one fills its field and takes
 * its words out of the title. Saving with suggestions still open keeps the title as typed.
 */
export function CaptureSuggestions({
  suggestions,
  onUse,
  onDismiss,
  disabled,
}: {
  suggestions: readonly CaptureSuggestion[];
  onUse: (suggestion: CaptureSuggestion) => void;
  onDismiss: (suggestion: CaptureSuggestion) => void;
  disabled: boolean;
}) {
  if (!suggestions.length) return null;
  return (
    <Section title="From your title">
      {suggestions.map((suggestion) => (
        <View
          key={suggestion.key}
          style={[formRow, { flexDirection: "row", alignItems: "center" }]}
        >
          <SettingLabel>{suggestion.label}</SettingLabel>
          <Actions inset={false}>
            <Action
              label="Use"
              accessibilityLabel={`Use: ${suggestion.label}`}
              disabled={disabled}
              onPress={() => onUse(suggestion)}
            />
            <Action
              label="Not this"
              accessibilityLabel={`Not this: ${suggestion.label}`}
              disabled={disabled}
              onPress={() => onDismiss(suggestion)}
            />
          </Actions>
        </View>
      ))}
    </Section>
  );
}
