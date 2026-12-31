import { Redirect } from "expo-router";
import { useContext } from "react";
import { SettingsAccentProvider } from "../../../components/settings-accent";
import { MailDecisions } from "../../../features/decisions/mail-decisions";
import { DecidedSenders } from "../../../features/mail/decided-senders";
import { InboxControls } from "../../../features/mail/inbox-controls";
import { inboxScope } from "../../../features/mail/logic";
import { MailThreadList } from "../../../features/mail/thread-list";

/** The page Mail opens on: what it asks, then the mail in groups, then what was already decided. */
export default function MailOverview() {
  const controls = useContext(InboxControls);
  if (!controls) return <Redirect href="/mail" />;
  return (
    <SettingsAccentProvider workspace="mail">
      <MailThreadList
        grouped
        scope={inboxScope}
        above={<MailDecisions section />}
        below={<DecidedSenders />}
      />
    </SettingsAccentProvider>
  );
}
