import { DateField } from "../tasks/date-field";
import type { DatePickProps } from "./date-pick";

/** The browser's own date control fits where it stands. */
export const DatePick = (props: DatePickProps) => <DateField dateOnly open leaves {...props} />;
