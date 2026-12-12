import { LegacyMessagesRedirect } from "../../features/manager/legacy-messages";

/** Legacy bookmark (inventory W-15): the manager conversation scoped to calendar. */
export default function CalendarMessagesRoute() {
  return <LegacyMessagesRedirect workspace="calendar" />;
}
