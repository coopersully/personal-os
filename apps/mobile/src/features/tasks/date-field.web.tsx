import { localClockAt, localMinuteChoices, parseLocalDate } from "@personal-os/domain";
import { useState } from "react";
import { View } from "react-native";
import { formRow } from "../../components/forms/form-rows";
import { SettingLabel } from "../../components/settings-row-content";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import type { DateFieldProps } from "./date-field";
import { SkippedTimeProblem } from "./skipped-time-problem";

/**
 * The browser's own date control, in the planning time zone. It reports whole dates only, so a
 * screen never has to read one that is still being typed.
 */
export function DateField({
  label,
  value,
  onChange,
  onValidityChange,
  dateOnly = false,
  onClose,
  bare = false,
  leaves = false,
}: DateFieldProps) {
  const t = useTheme();
  const timezone = useAuth().state.user?.planningTimezone;
  // A year arrives one digit at a time, so 2026 is the year 0002 first.
  const [typing, setTyping] = useState<string>();
  const [skipped, setSkipped] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (!timezone) return null;
  const clock = value && !dateOnly ? localClockAt(new Date(value), timezone) : null;
  const time = (minute: number) =>
    [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, "0")).join(":");
  const chosen = clock ? `${clock.date}T${time(clock.minute)}` : dateOnly ? (value ?? "") : "";
  const read = (text: string) => {
    if (!text || dateOnly) return text || null;
    const minute = Number(text.slice(11, 13)) * 60 + Number(text.slice(14, 16));
    const choices = localMinuteChoices(parseLocalDate(text.slice(0, 10)), minute, timezone);
    return choices.find((stamp) => stamp === value) ?? choices[0];
  };
  return (
    // On a narrow phone the date goes under its label instead of squeezing it.
    <View style={bare ? { alignItems: "flex-start" } : [formRow, { flexWrap: "wrap" }]}>
      {!bare && (
        <SettingLabel style={{ flex: 0, flexGrow: 1, flexBasis: "auto" }}>{label}</SettingLabel>
      )}
      <input
        key={attempt}
        // biome-ignore lint/a11y/noAutofocus: the person just asked for this field.
        autoFocus={leaves}
        onKeyDown={(event) => {
          if (leaves && (event.key === "Enter" || event.key === "Escape")) {
            event.preventDefault();
            event.stopPropagation();
            onClose?.();
          }
        }}
        aria-label={label}
        aria-invalid={skipped || undefined}
        type={dateOnly ? "date" : "datetime-local"}
        max={dateOnly ? "9999-12-31" : "9999-12-31T23:59"}
        value={typing ?? chosen}
        onChange={(event) => {
          const text = event.currentTarget.value;
          const whole = !text || Number(text.slice(0, 4)) >= 1000;
          if (!whole) return setTyping(text);
          const next = read(text);
          const missing = next === undefined;
          setTyping(missing ? text : undefined);
          setSkipped(missing);
          onValidityChange?.(!missing);
          if (!missing) onChange(next);
        }}
        onBlur={(event) => {
          // Live filters have no submit step. Revert a rejected time to the active filter
          // on blur so a shortcut or Reset cannot leave invalid text over a new value.
          if (!skipped || !onValidityChange) {
            setTyping(undefined);
            setSkipped(false);
          }
          // A date left without its time counts as empty, though the browser keeps showing it.
          if (event.currentTarget.validity.badInput) setAttempt((count) => count + 1);
          if (leaves) onClose?.();
        }}
        style={{
          background: "transparent",
          border: 0,
          color: t.ink,
          colorScheme: t.dark ? "dark" : "light",
          fontFamily: "inherit",
          fontSize: bare ? 15 : 17,
          marginLeft: bare ? 0 : "auto",
          padding: bare ? 0 : undefined,
          minHeight: 32,
          minWidth: 0,
          textAlign: "right",
        }}
      />
      {skipped && <SkippedTimeProblem label={label} />}
    </View>
  );
}
