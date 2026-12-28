import { useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { formRow, Group } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { SettingLabel, SettingValue } from "../../components/settings-row-content";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";

const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** "Every day", or the short names of the chosen days. */
export const daysLabel = (selected: readonly number[]) =>
  selected.length === 7
    ? "Every day"
    : selected.length === 0
      ? "Choose days"
      : selected.map((day) => days[day]?.slice(0, 3)).join(", ");
export function DaySelection({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number[] | undefined;
  onChange: (value: number[] | undefined) => void;
  disabled?: boolean;
}) {
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const t = useTheme();
  const [expanded, setExpanded] = useState(false);
  const selected = value ?? [0, 1, 2, 3, 4, 5, 6];
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${daysLabel(selected)}`}
        disabled={disabled}
        accessibilityState={{ expanded, disabled }}
        onPress={() => {
          if (!disabledRef.current) setExpanded(!expanded);
        }}
        style={({ pressed }) => [formRow, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
      >
        <SettingLabel>{label}</SettingLabel>
        <SettingValue>{daysLabel(selected)}</SettingValue>
        <Chevron />
      </Pressable>
      <Modal
        visible={expanded}
        presentationStyle="formSheet"
        animationType="slide"
        onRequestClose={() => setExpanded(false)}
      >
        <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: t.canvas }}>
          <SheetHeader title={label} label="Done" onClose={() => setExpanded(false)} />
          <ScrollView contentContainerStyle={{ padding: spacing.page }}>
            <Group>
              {days.map((day, index) => (
                <Pressable
                  key={day}
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${label}, ${day}`}
                  disabled={disabled}
                  accessibilityState={{ checked: selected.includes(index), disabled }}
                  onPress={() => {
                    if (disabledRef.current) return;
                    const next = selected.includes(index)
                      ? selected.filter((v) => v !== index)
                      : [...selected, index].sort();
                    onChange(next.length === 7 ? undefined : next);
                  }}
                  style={formRow}
                >
                  <SettingLabel>{day}</SettingLabel>
                  {selected.includes(index) && <Icon name="save" color={t.ink} size={22} />}
                </Pressable>
              ))}
            </Group>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
