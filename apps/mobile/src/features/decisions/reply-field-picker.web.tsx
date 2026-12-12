import type { PlanningPickerProps } from "../../components/forms/planning-picker";

export function ReplyFieldPicker({ label, value, onChange, mode, disabled }: PlanningPickerProps) {
  return (
    <label className="grid gap-1 px-2 py-1 text-sm">
      {label}
      <input
        className="rounded-md border bg-background p-2"
        type={mode}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
    </label>
  );
}
