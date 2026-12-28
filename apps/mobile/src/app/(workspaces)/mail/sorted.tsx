import { Redirect } from "expo-router";
import { useContext } from "react";
import { InboxControls } from "../../../features/mail/inbox-controls";
import { inboxScope } from "../../../features/mail/logic";
import { MailThreadList } from "../../../features/mail/thread-list";

/** The inbox in groups. The browser and the Mac have the counts above their list instead. */
export default function Sorted() {
  const controls = useContext(InboxControls);
  return controls ? <MailThreadList grouped scope={inboxScope} /> : <Redirect href="/mail" />;
}
