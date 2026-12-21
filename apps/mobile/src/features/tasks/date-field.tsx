import { Field } from "./ui";
export interface DateFieldProps {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
  dateOnly?: boolean;
  due?: boolean;
}
export function DateField({ label, value, onChange, dateOnly = false }: DateFieldProps) {
  return (
    <Field
      label={`${label} (${dateOnly ? "YYYY-MM-DD" : "ISO date/time"})`}
      value={value ?? ""}
      onChangeText={(text) => onChange(text || null)}
      placeholder={dateOnly ? "2026-12-15" : "2026-12-15T09:00:00-05:00"}
    />
  );
}
