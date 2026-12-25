import { useState } from "react";
import { View } from "react-native";
import { useTheme } from "../../theme";
import { SettingLabel } from "../settings-row-content";
import { formRow } from "./form-rows";
import type { PlanningPickerProps } from "./planning-picker";

/** The browser's own date or time picker, in a form row. */
export function PlanningPicker({
  label,
  value,
  onChange,
  mode,
  disabled = false,
}: PlanningPickerProps) {
  const t = useTheme();
  // What is being typed. Typing 2027 passes through the years 2, 20 and 202, which are real dates.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    // On a narrow phone the picker goes under its label instead of squeezing it.
    <View style={[formRow, { flexWrap: "wrap" }]}>
      <SettingLabel style={{ flex: 0, flexGrow: 1, flexBasis: "auto" }}>{label}</SettingLabel>
      <input
        aria-label={label}
        type={mode}
        value={draft ?? value}
        disabled={disabled}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setDraft(next);
          if (!next || mode === "time" || Number(next.slice(0, next.indexOf("-"))) >= 1000)
            onChange(next);
        }}
        onBlur={() => setDraft(null)}
        style={{
          // Safari draws nothing in an empty field, so it keeps room to tap.
          minWidth: 140,
          minHeight: 32,
          marginLeft: "auto",
          padding: 0,
          border: 0,
          background: "transparent",
          color: value ? t.ink : t.secondary,
          font: "inherit",
          fontSize: 17,
          textAlign: "right",
          opacity: disabled ? 0.4 : 1,
        }}
      />
    </View>
  );
}
