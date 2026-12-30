import { useEffect, useId, useRef, useState } from "react";
import { Text, View } from "react-native";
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
  error,
}: PlanningPickerProps) {
  const t = useTheme();
  const field = useRef<HTMLInputElement>(null);
  const issueId = useId();
  useEffect(() => {
    if (error) field.current?.focus();
  }, [error]);
  // What is being typed. Typing 2027 passes through the years 2, 20 and 202, which are real dates.
  const [draft, setDraft] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  return (
    // On a narrow phone the picker goes under its label instead of squeezing it.
    <View style={[formRow, { flexWrap: "wrap" }]}>
      <SettingLabel style={{ flex: 0, flexGrow: 1, flexBasis: "auto" }}>{label}</SettingLabel>
      <input
        key={attempt}
        ref={field}
        aria-invalid={!!error}
        aria-describedby={error ? issueId : undefined}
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
        onBlur={(event) => {
          setDraft(null);
          // A half-typed value counts as empty, though the browser keeps showing it.
          if (event.currentTarget.validity.badInput) setAttempt((count) => count + 1);
        }}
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
      {error && (
        <Text
          nativeID={issueId}
          accessibilityRole="alert"
          style={{ width: "100%", color: t.destructive }}
        >
          {error}
        </Text>
      )}
    </View>
  );
}
