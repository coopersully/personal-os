import { LegacyMessagesRedirect } from "../../features/manager/legacy-messages";

/** Legacy bookmark (inventory W-15): the manager conversation scoped to mail. */
export default function MailMessagesRoute() {
  return <LegacyMessagesRedirect workspace="mail" />;
}
