import { PlanningPicker, type PlanningPickerProps } from "../../components/forms/planning-picker";

/** A clock-only value has no date. UTC prevents today's DST gap from normalizing it.
 * The event's selected date and true source zone remain authoritative in draft validation.
 */
export function CalendarTimePicker(props: Omit<PlanningPickerProps, "mode" | "timeZone">) {
  return <PlanningPicker {...props} mode="time" timeZone="UTC" />;
}
