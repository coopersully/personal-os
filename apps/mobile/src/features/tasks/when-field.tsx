import { addLocalDays, localDateAt } from "@personal-os/domain";
import { useState } from "react";
import { View } from "react-native";
import { FilterChip } from "../../components/filter-chip";
import { useSettingsAccent } from "../../components/settings-accent";
import { SettingLabel } from "../../components/settings-row-content";
import { spacing } from "../../theme";
import { useAuth } from "../auth/context";
import { DateField } from "./date-field";

const day = ({ year, month, day }: { year: number; month: number; day: number }) =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** The day to do a task: today, tomorrow or a date. Tapping the chosen day again clears it. */
export function WhenField({
  value,
  onChange,
  disabled = false,
}: {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const accent = useSettingsAccent();
  const { state } = useAuth();
  const timezone = state.user?.planningTimezone;
  const [picking, setPicking] = useState(false);
  if (!timezone) return null;
  const today = localDateAt(new Date(), timezone);
  const near = [
    { label: "Today", value: day(today) },
    { label: "Tomorrow", value: day(addLocalDays(today, 1)) },
  ];
  const other = !!value && !near.some((option) => option.value === value);
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
        }}
      >
        <SettingLabel style={{ flex: 0, flexBasis: "100%" }}>When</SettingLabel>
        {near.map((option) => (
          <FilterChip
            key={option.label}
            label={option.label}
            selected={value === option.value}
            color={accent}
            disabled={disabled}
            onPress={() => {
              setPicking(false);
              onChange(value === option.value ? null : option.value);
            }}
          />
        ))}
        <FilterChip
          label="Pick a date"
          icon="calendar"
          selected={other}
          color={accent}
          disabled={disabled}
          onPress={() => setPicking((open) => !open)}
        />
      </View>
      {(other || picking) && (
        <DateField
          key={picking ? "picking" : "chosen"}
          dateOnly
          open={picking}
          label="Work day"
          value={value}
          onChange={onChange}
        />
      )}
    </>
  );
}
