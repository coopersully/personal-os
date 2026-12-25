import type { CalendarEvent } from "@personal-os/domain";
import type { ComponentProps } from "react";
import { HoldPressable } from "../../components/hold-pressable";
import { RecordRow } from "../../components/record-row";
import { useEventHold } from "./event-actions";

/** An event drawn in its own shape, such as a block of the day, with the event's menu on it. */
export function EventPressable({
  event,
  ...props
}: { event: CalendarEvent } & Omit<ComponentProps<typeof HoldPressable>, "hold" | "name">) {
  return <HoldPressable {...props} name={event.title} hold={useEventHold(event)} />;
}

/** An event as a row, with the event's menu on it. */
export function EventRecordRow({
  event,
  ...props
}: { event: CalendarEvent } & Omit<ComponentProps<typeof RecordRow>, "hold">) {
  return <RecordRow {...props} hold={useEventHold(event)} />;
}
