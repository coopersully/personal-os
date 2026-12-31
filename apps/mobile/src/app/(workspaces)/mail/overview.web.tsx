import { SettingsAccentProvider } from "../../../components/settings-accent";
import { MailDecisions } from "../../../features/decisions/mail-decisions";
import { BrowserMailOverview } from "../../../features/mail/browser-overview.web";
import { DecidedSenders } from "../../../features/mail/decided-senders";

export default function MailOverview() {
  return (
    <SettingsAccentProvider workspace="mail">
      <BrowserMailOverview above={<MailDecisions section />} below={<DecidedSenders />} />
    </SettingsAccentProvider>
  );
}
