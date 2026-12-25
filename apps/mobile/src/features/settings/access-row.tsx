import type { AgentAccessArea, AgentAccessLevel } from "@personal-os/domain";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { radius, spacing, touchTarget, useTheme } from "../../theme";

/** The parts of nohmi a person decides about, in the words every access page uses. */
export const accessAreas: Record<
  AgentAccessArea,
  { label: string; detail?: string; icon: IconName }
> = {
  mail: { label: "Mail", icon: "mail" },
  tasks: { label: "Tasks", detail: "Goals and reminders too", icon: "tasks" },
  calendar: { label: "Calendar", icon: "calendar" },
  finances: { label: "Finances", icon: "finances" },
  notes: { label: "Notes", detail: "Never your private pages", icon: "note" },
  storage: {
    label: "Cloud storage",
    detail: "Only in the accounts you turn on",
    icon: "cloud",
  },
  memory: {
    label: "Memory",
    detail: "About you, and saved X posts",
    icon: "memory",
  },
  today: { label: "Today", detail: "Brief, activity and upkeep", icon: "today" },
  texting: { label: "Texting", detail: "Your texts with nohmi", icon: "reply" },
};
const accessLevels: Record<AgentAccessLevel, string> = {
  off: "Off",
  read: "Read",
  change: "Change",
};

export function useAreaColor() {
  const t = useTheme();
  return (area: AgentAccessArea) =>
    area === "memory"
      ? rowTone.memory
      : area === "today"
        ? rowTone.orange
        : area === "texting"
          ? rowTone.gray
          : area === "storage"
            ? rowTone.storage
            : t[area];
}

/** Short choices side by side, from off to the most an app may do. */
export function LevelPicker<T extends string>({
  label,
  levels,
  value,
  color,
  disabled = false,
  onChange,
}: {
  label: string;
  levels: readonly { value: T; label: string }[];
  value: T;
  color: string;
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.levels, { backgroundColor: t.canvas }]}
    >
      {levels.map((level) => {
        const checked = level.value === value;
        const off = level.value === "off";
        return (
          <Pressable
            key={level.value}
            accessibilityRole="radio"
            accessibilityLabel={`${label}: ${level.label}`}
            accessibilityState={{ checked, disabled }}
            // React Native Web drops the state above.
            aria-checked={checked}
            disabled={disabled}
            onPress={() => onChange(level.value)}
            style={[styles.level, checked && { backgroundColor: off ? t.secondary : color }]}
          >
            <Text
              maxFontSizeMultiplier={1.4}
              style={{
                color: checked ? (off || color === t.ink ? t.canvas : "#ffffff") : t.secondary,
                fontSize: 14,
                fontWeight: checked ? "600" : "500",
              }}
            >
              {level.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One part of nohmi with Off, Read and Change side by side. */
export function AccessRow({
  area,
  offered,
  value,
  disabled = false,
  onChange,
}: {
  area: AgentAccessArea;
  /** Empty when there is nothing to choose. */
  offered: readonly AgentAccessLevel[];
  value: AgentAccessLevel;
  disabled?: boolean;
  onChange: (level: AgentAccessLevel) => void;
}) {
  const t = useTheme();
  const { label, detail, icon } = accessAreas[area];
  const color = useAreaColor()(area);
  return (
    <View style={styles.row}>
      <RowTile icon={icon} color={color} />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 72 }}>
        <Text maxFontSizeMultiplier={1.8} style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
          {label}
        </Text>
        {detail && <Text style={{ color: t.secondary, fontSize: 13 }}>{detail}</Text>}
      </View>
      {offered.length ? (
        <LevelPicker
          label={label}
          levels={offered.map((level) => ({ value: level, label: accessLevels[level] }))}
          value={value}
          color={color}
          disabled={disabled}
          onChange={onChange}
        />
      ) : (
        <Text style={{ color: t.secondary, fontSize: 14 }}>Read and send</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 61,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  levels: { flexDirection: "row", borderRadius: radius.pill, padding: 3 },
  level: {
    minHeight: touchTarget - 6,
    minWidth: 46,
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
