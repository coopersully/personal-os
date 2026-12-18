import { SettingsWebAddress } from "../../../features/settings/web-page";
import { MailRuleSettingsScreen } from "../../../features/settings/workspaces";

/** Browser: the canonical `/settings?page=…` address replaces this one (NOH-158). */
export default function BrowserSettingsAddress() {
  return (
    <SettingsWebAddress selected="mail">
      <MailRuleSettingsScreen />
    </SettingsWebAddress>
  );
}
