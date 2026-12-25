import { localClockAt, localDateTimeToUtc } from "@personal-os/domain";
import { useState } from "react";
import { View } from "react-native";
import { formRow } from "../../components/forms/form-rows";
import { SettingLabel } from "../../components/settings-row-content";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import type { DateFieldProps } from "./date-field";

/**
 * The browser's own date control, in the planning time zone. It reports whole dates only, so a
 * screen never has to read one that is still being typed.
 */
export function DateField({ label, value, onChange, dateOnly = false }: DateFieldProps) {
  const t = useTheme();
  const timezone = useAuth().state.user?.planningTimezone;
  // A year arrives one digit at a time, so 2026 is the year 0002 first.
  const [typing, setTyping] = useState<string>();
  if (!timezone) return null;
  const clock = value && !dateOnly ? localClockAt(new Date(value), timezone) : null;
  const time = (minute: number) =>
    [Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, "0")).join(":");
  const chosen = clock ? `${clock.date}T${time(clock.minute)}` : dateOnly ? (value ?? "") : "";
  const read = (text: string) =>
    dateOnly
      ? text
      : localDateTimeToUtc(
          {
            year: Number(text.slice(0, 4)),
            month: Number(text.slice(5, 7)),
            day: Number(text.slice(8, 10)),
          },
          Number(text.slice(11, 13)) * 60 + Number(text.slice(14, 16)),
          timezone,
        ).toISOString();
  return (
    <View style={formRow}>
      <SettingLabel>{label}</SettingLabel>
      <input
        aria-label={label}
        type={dateOnly ? "date" : "datetime-local"}
        max={dateOnly ? "9999-12-31" : "9999-12-31T23:59"}
        value={typing ?? chosen}
        onChange={(event) => {
          const text = event.currentTarget.value;
          const whole = !text || Number(text.slice(0, 4)) >= 1000;
          setTyping(whole ? undefined : text);
          if (whole) onChange(text ? read(text) : null);
        }}
        onBlur={() => setTyping(undefined)}
        style={{
          background: "transparent",
          border: 0,
          color: t.ink,
          colorScheme: t.dark ? "dark" : "light",
          fontFamily: "inherit",
          fontSize: 17,
          minHeight: 32,
          minWidth: 0,
          textAlign: "right",
        }}
      />
    </View>
  );
}
