import { Field } from "./ui";
export interface DateFieldProps {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  /** A completed wall-clock entry may be missing on a clock-change day. */
  onValidityChange?: (valid: boolean) => void;
  dateOnly?: boolean;
  due?: boolean;
  /** Starts on the calendar instead of the row that opens it. */
  open?: boolean;
  /** Told when Done, Clear or a shortcut ends the choice, for a caller that shows the value. */
  onClose?: (() => void) | undefined;
  /** Only the browser's control, where its name stands above or beside it already. */
  bare?: boolean;
  /** In a browser, Return, Escape and leaving the field end the choice too. */
  leaves?: boolean;
}
export function DateField({ label, value, onChange, dateOnly = false }: DateFieldProps) {
  return (
    <Field
      label={`${label} (ISO date/time)`}
      value={value ?? ""}
      onChangeText={(text) => onChange(text || null)}
      placeholder={dateOnly ? "2026-12-15" : "2026-12-15T09:00:00-05:00"}
    />
  );
}
